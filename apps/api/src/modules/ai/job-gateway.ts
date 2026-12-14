import { semanticDigest, sha256 } from '../../foundation/semantic-identity.js';
import {
  dispatchGeneration,
  type GenerationDispatchStore,
} from './generation-dispatch.js';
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
        authority.organizationId,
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
  const submission = parseAiJobSubmission(untrustedSubmission);
  const definition = environment.jobs.resolve(
    submission.type,
    submission.version,
  );
  assertVerifiedAuthority(authority, definition.requiredPermission);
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
  return {
    submission,
    authority,
    definition,
    route,
    prepared,
    operationKey:
      internal.operationKey ??
      operationIdentity(submission, authority, prepared.requestDigest),
  };
}

/** Executes an existing durable reservation. The pinned route is rechecked first. */
export async function executeAdmittedAiJob<Output = unknown>(
  environment: AiJobExecutionEnvironment,
  admission: AiJobAdmission,
  internal: { attempt?: number } = {},
): Promise<AiJobResult<Output>> {
  const { definition, authority, prepared, operationKey } = admission;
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
  const receipt = await dispatchGeneration(
    environment.dispatchStore,
    operationKey,
    prepared.requestDigest,
    async (claim) => {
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
          attempt,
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
    },
  );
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
    artifactDigest: receipt.artifactDigest,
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
