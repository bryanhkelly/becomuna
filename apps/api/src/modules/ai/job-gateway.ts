import { semanticDigest, sha256 } from '../../foundation/semantic-identity.js';
import {
  dispatchGeneration,
  type GenerationDispatchStore,
} from './generation-dispatch.js';
import {
  dispatchDurableGeneration,
  prepareDurableGenerationAdmission,
  type DurableGenerationDispatchStore,
} from './durable-generation-dispatch.js';
import {
  AiJobError,
  assertVerifiedAuthority,
  parseAiJobSubmission,
  type AiJobSubmission,
  type VerifiedAiJobAuthority,
} from './job-contracts.js';
import type {
  AiJobDefinition,
  AiJobRegistry,
  AiPreparedJob,
} from './job-registry.js';
import type { AiProviderRegistry } from './provider-registry.js';
import {
  routeAiJob,
  type AiRouteDecision,
  type AiRoutingPolicy,
} from './routing.js';
import { aiJobTelemetry } from './telemetry.js';
import type { AiCompletion } from './provider.js';

export interface AiJobExecutionEnvironment {
  jobs: AiJobRegistry;
  providers: AiProviderRegistry;
  policy: Readonly<AiRoutingPolicy>;
  dispatchStore: GenerationDispatchStore;
  durableStore?: DurableGenerationDispatchStore;
  now?: () => number;
}

/** Internal admission snapshot used to reserve the exact operation before egress. */
export interface AiJobAdmission {
  submission: AiJobSubmission;
  authority: Readonly<VerifiedAiJobAuthority>;
  definition: AiJobDefinition;
  route: AiRouteDecision;
  prepared: AiPreparedJob;
  operationKey: string;
  durable?: { runId: string; executionId: string };
}

export interface AiJobRouteEvidence {
  selected: {
    providerId: string;
    connectionId: string;
    accountId: string;
    model: string;
    configurationRevision: string;
  };
  policyVersion: string;
  jobKey: string;
  exclusions: AiRouteDecision['exclusions'];
}

export interface AiJobResult<Output = unknown> {
  status: 'accepted';
  output: Output;
  operationKey: string;
  requestDigest: string;
  artifactDigest: string;
  durable?: {
    runId: string;
    executionId: string;
    attemptId: string;
    leaseGeneration: number;
  };
  route: AiJobRouteEvidence;
  provenance: {
    provider: string;
    requestedModel: string;
    actualModel: string;
    providerReference: string;
    adapterVersion: string;
    configurationRevision: string;
    reservedMicros: number;
    actualMicros: null;
    usage: AiCompletion['usage'];
    durationMs: number;
  };
  telemetry: ReturnType<typeof aiJobTelemetry>;
  approved: false;
  readyForRelease: false;
}

function operationIdentity(
  submission: AiJobSubmission,
  authority: Readonly<VerifiedAiJobAuthority>,
  requestDigest: string,
) {
  return (
    'ai-' +
    sha256(
      [
        authority.actorId,
        authority.organizationId ?? '',
        submission.idempotencyKey,
        submission.type,
        submission.version,
        requestDigest,
      ].join('\u0000'),
    )
  );
}

/** Validates rights and pins the route/request before any reservation or egress. */
export async function prepareAiJobAdmission(
  environment: AiJobExecutionEnvironment,
  untrustedSubmission: unknown,
  authority: Readonly<VerifiedAiJobAuthority>,
  internal: { operationKey?: string } = {},
): Promise<AiJobAdmission> {
  if (authority.durable && !environment.durableStore)
    throw new AiJobError('invalid_submission');
  const submission = parseAiJobSubmission(untrustedSubmission);
  const definition = environment.jobs.resolve(
    submission.type,
    submission.version,
  );
  assertVerifiedAuthority(
    authority,
    definition.requiredPermission,
    definition.allowsNoOrganization,
  );
  let input: unknown;
  try {
    input = definition.parseInput(submission.input);
  } catch {
    throw new AiJobError('invalid_job_input');
  }
  const route = routeAiJob(
    definition,
    authority,
    environment.providers.list(),
    environment.policy,
  );
  let prepared: AiPreparedJob;
  try {
    prepared = await definition.prepare(input, {
      authority,
      destination: route.selected.destination,
    });
  } catch (error) {
    if (error instanceof AiJobError) throw error;
    throw new AiJobError('job_preparation_denied');
  }
  if (
    !/^[a-f0-9]{64}$/.test(prepared.requestDigest) ||
    prepared.request.maxOutputTokens >
      definition.requirements.maximumOutputTokens
  ) {
    throw new AiJobError('job_preparation_denied');
  }
  const operationKey =
    internal.operationKey ??
    operationIdentity(submission, authority, prepared.requestDigest);
  const admitted = {
    submission,
    authority,
    definition,
    route,
    prepared,
    operationKey,
  };
  if (!environment.durableStore) return admitted;
  const durable = await environment.durableStore.admit(
    prepareDurableGenerationAdmission(admitted),
  );
  return { ...admitted, durable };
}

/** Executes an existing durable reservation. The pinned route is rechecked first. */
export async function executeAdmittedAiJob<Output = unknown>(
  environment: AiJobExecutionEnvironment,
  admission: AiJobAdmission,
  internal: { attempt?: number } = {},
): Promise<AiJobResult<Output>> {
  const { definition, authority, prepared, operationKey } = admission;
  if ((authority.durable || admission.durable) && !environment.durableStore)
    throw new AiJobError('invalid_submission');
  const provider = environment.providers
    .list()
    .find(
      (candidate) =>
        candidate.providerId === admission.route.selected.providerId &&
        candidate.connectionId === admission.route.selected.connectionId &&
        candidate.model === admission.route.selected.model,
    );
  if (!provider) throw new AiJobError('route_configuration_mismatch');
  // Recheck hard eligibility without changing the admitted provider identity.
  routeAiJob(definition, authority, [provider], environment.policy);
  const attempt = internal.attempt ?? 0;
  if (!Number.isSafeInteger(attempt) || attempt < 0)
    throw new AiJobError('invalid_submission');
  const started = (environment.now ?? Date.now)();
  let output: unknown;
  let completion: AiCompletion | undefined;
  let durationMs = 0;
  let reservedMicros = 0;
  const invokeProvider = async (
    claim: { reservedMicros: number; configurationRevision: string },
    providerAttempt: number,
  ) => {
    reservedMicros = claim.reservedMicros;
    if (claim.configurationRevision !== provider.configurationRevision)
      throw new AiJobError('route_configuration_mismatch');
    completion = await provider.adapter.execute({
      job: {
        type: definition.type,
        version: definition.version,
        ownerDomain: definition.ownerDomain,
      },
      execution: {
        mode: definition.requirements.executionMode,
        operationKey,
        requestDigest: prepared.requestDigest,
        attempt: providerAttempt,
      },
      requirements: definition.requirements,
      route: {
        providerId: provider.providerId,
        connectionId: provider.connectionId,
        accountId: provider.accountId,
        requestedModel: provider.model,
        configurationRevision: provider.configurationRevision,
      },
      request: prepared.request,
    });
    if (completion.provider !== provider.providerId)
      throw new AiJobError('provider_identity_mismatch');
    if (!provider.acceptedActualModels.includes(completion.model))
      throw new AiJobError('model_mismatch');
    try {
      output = await prepared.validate(completion.text);
    } catch {
      throw new AiJobError('output_validation_failed');
    }
    durationMs = (environment.now ?? Date.now)() - started;
    return {
      operationKey,
      requestDigest: prepared.requestDigest,
      configurationRevision: provider.configurationRevision,
      artifactDigest: semanticDigest(
        'ai-job-output/v1',
        [prepared.requestDigest],
        { text: completion.text },
      ),
    };
  };
  let artifactDigest: string;
  let durableEvidence:
    | {
        runId: string;
        executionId: string;
        attemptId: string;
        leaseGeneration: number;
      }
    | undefined;
  if (environment.durableStore) {
    if (internal.attempt !== undefined || !admission.durable)
      throw new AiJobError('invalid_submission');
    const priceRevision = provider.priceRevision;
    if (!priceRevision) throw new AiJobError('route_configuration_mismatch');
    const executed = await dispatchDurableGeneration(
      environment.durableStore,
      operationKey,
      prepared.requestDigest,
      async (claim) => {
        if (
          claim.runId !== admission.durable?.runId ||
          claim.executionId !== admission.durable.executionId ||
          claim.providerId !== provider.providerId ||
          claim.connectionId !== provider.connectionId ||
          claim.accountId !== provider.accountId ||
          claim.requestedModel !== provider.model ||
          claim.adapterVersion !== provider.adapterVersion ||
          claim.destination !== provider.destination ||
          claim.jobType !== definition.type ||
          claim.jobVersion !== definition.version ||
          claim.contractDigest !== definition.definitionDigest ||
          claim.outputProfile !== definition.requirements.outputProfile ||
          claim.executionMode !== definition.requirements.executionMode
        ) {
          throw new AiJobError('route_configuration_mismatch');
        }
        const base = await invokeProvider(claim, claim.attemptNumber - 1);
        const current = completion;
        if (!current) throw new AiJobError('output_validation_failed');
        return {
          ...base,
          validationDigest: semanticDigest(
            'ai-job-validation/v1',
            [definition.definitionDigest, base.artifactDigest],
            {
              jobType: definition.type,
              jobVersion: definition.version,
              requestDigest: prepared.requestDigest,
              outputProfile: definition.requirements.outputProfile,
            },
          ),
          providerReference: current.reference,
          actualModel: current.model,
          priceRevision,
          usage: current.usage
            ? {
                status: 'actual',
                inputTokens: current.usage.inputTokens,
                outputTokens: current.usage.outputTokens,
                totalTokens: current.usage.totalTokens,
              }
            : { status: 'unknown' },
        };
      },
    );
    artifactDigest = executed.receipt.artifactDigest;
    durableEvidence = {
      runId: executed.claim.runId,
      executionId: executed.claim.executionId,
      attemptId: executed.claim.attemptId,
      leaseGeneration: executed.claim.leaseGeneration,
    };
  } else {
    const receipt = await dispatchGeneration(
      environment.dispatchStore,
      operationKey,
      prepared.requestDigest,
      (claim) => invokeProvider(claim, attempt),
    );
    artifactDigest = receipt.artifactDigest;
  }
  if (!completion) throw new AiJobError('output_validation_failed');
  const evidence = {
    provider: completion.provider,
    requestedModel: provider.model,
    actualModel: completion.model,
    providerReference: completion.reference,
    adapterVersion: provider.adapterVersion,
    configurationRevision: provider.configurationRevision,
    reservedMicros,
    actualMicros: null,
    usage: completion.usage,
    durationMs,
  };
  return {
    status: 'accepted',
    output: output as Output,
    operationKey,
    requestDigest: prepared.requestDigest,
    artifactDigest,
    ...(durableEvidence ? { durable: durableEvidence } : {}),
    route: {
      selected: {
        providerId: provider.providerId,
        connectionId: provider.connectionId,
        accountId: provider.accountId,
        model: provider.model,
        configurationRevision: provider.configurationRevision,
      },
      policyVersion: admission.route.policyVersion,
      jobKey: admission.route.jobKey,
      exclusions: admission.route.exclusions,
    },
    provenance: evidence,
    telemetry: aiJobTelemetry({
      operationKey,
      requestDigest: prepared.requestDigest,
      jobType: definition.type,
      jobVersion: definition.version,
      provider: evidence.provider,
      requestedModel: evidence.requestedModel,
      actualModel: evidence.actualModel,
      providerReference: evidence.providerReference,
      policyVersion: admission.route.policyVersion,
      adapterVersion: evidence.adapterVersion,
      configurationRevision: evidence.configurationRevision,
      reservedMicros: evidence.reservedMicros,
      durationMs,
    }),
    approved: false,
    readyForRelease: false,
  };
}

/** Convenience composition for an already reserved fixture/canonical store. */
export async function executeAiJob<Output = unknown>(
  environment: AiJobExecutionEnvironment,
  untrustedSubmission: unknown,
  authority: Readonly<VerifiedAiJobAuthority>,
  internal: { operationKey?: string; attempt?: number } = {},
): Promise<AiJobResult<Output>> {
  const admission = await prepareAiJobAdmission(
    environment,
    untrustedSubmission,
    authority,
    {
      ...(internal.operationKey ? { operationKey: internal.operationKey } : {}),
    },
  );
  return executeAdmittedAiJob(environment, admission, {
    ...(internal.attempt !== undefined ? { attempt: internal.attempt } : {}),
  });
}

/** Explicit linked reroute only after a definitive prior failure. */
export async function rerouteAiJob<Output = unknown>(
  environment: AiJobExecutionEnvironment,
  prior: {
    operationKey: string;
    disposition: 'failed' | 'uncertain';
    failedProviderId: string;
  },
  authorization: { explicitlyAuthorized: boolean; reason: string },
  submission: unknown,
  authority: Readonly<VerifiedAiJobAuthority>,
): Promise<AiJobResult<Output>> {
  if (!authorization.explicitlyAuthorized || !authorization.reason.trim())
    throw new AiJobError('reroute_unauthorized');
  if (prior.disposition === 'uncertain')
    throw new AiJobError('uncertain_prior_execution');
  const eligible = environment.providers
    .list()
    .filter((provider) => provider.providerId !== prior.failedProviderId);
  if (eligible.length === environment.providers.list().length)
    throw new AiJobError('incompatible_reroute');
  const operationKey =
    prior.operationKey +
    '-reroute-' +
    sha256(authorization.reason).slice(0, 16);
  return executeAiJob<Output>(
    {
      ...environment,
      providers: { list: () => eligible },
    },
    submission,
    authority,
    { operationKey, attempt: 1 },
  );
}
