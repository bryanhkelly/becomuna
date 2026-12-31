import {
  loadAiProvider,
  type ConnectedProvider,
} from './modules/ai/configuration.js';
import {
  AiJobError,
  type VerifiedAiJobAuthority,
} from './modules/ai/job-contracts.js';
import {
  executeAdmittedAiJob,
  prepareAiJobAdmission,
  type AiJobExecutionEnvironment,
} from './modules/ai/job-gateway.js';
import {
  createAiJobRegistry,
  type AiJobDefinition,
} from './modules/ai/job-registry.js';
import { AiProviderError, type AiProvider } from './modules/ai/provider.js';
import {
  createAiProviderAdapter,
  createAiProviderRegistry,
  type AiProviderRegistration,
} from './modules/ai/provider-registry.js';
import {
  isTextProviderName,
  textProviders,
  type TextProviderEntry,
} from './modules/ai/provider-catalog.js';
import type { AiRoutingPolicy } from './modules/ai/routing.js';

function entryOf(provider: AiProvider): TextProviderEntry {
  if (!isTextProviderName(provider.name))
    throw new Error('AI provider is unsupported');
  return textProviders[provider.name];
}

/**
 * Whether a provider answered with a dated or numbered release of the model
 * that was asked for, or left out the host that Hugging Face takes after a
 * colon. A different model is never the same one.
 */
export function isReleaseOf(requested: string, actual: string): boolean {
  const asked = requested.toLowerCase();
  const answered = actual.toLowerCase();
  return (
    answered === asked ||
    answered === asked.split(':')[0] ||
    (answered.startsWith(asked + '-') &&
      /^\d[\d-]*$/.test(answered.slice(asked.length + 1)))
  );
}

/** Records the dispatch durably; false means another caller holds it. */
export type ClaimDispatch = (dispatch: {
  operationKey: string;
  requestDigest: string;
  provider: string;
  model: string;
}) => Promise<boolean>;

/** A platform job that gave no accepted output. */
export class PlatformJobError extends Error {
  constructor(
    /** Whether the request may have reached the provider. */
    readonly dispatched: boolean,
    /** What the provider or the output check said, when it said something. */
    readonly reason: AiProviderError['code'] | 'unusable' | undefined,
    /** The job was refused before dispatch by routing or its own checks. */
    readonly denied: boolean,
  ) {
    super('Platform AI job gave no result');
    this.name = 'PlatformJobError';
  }
}

/**
 * Runs one registered text job on a platform-configured provider, reached
 * only from the server and only through the shared job gateway. The gateway
 * picks the provider from the ones the job may use, in that order, before
 * anything is sent; there is no fallback after that and no caller-selected
 * model. The consuming domain keeps the durable record: its claim commits
 * before the provider is called.
 */
export function createPlatformJobRunner<Output>(options: {
  connections: readonly ConnectedProvider[];
  /** The providers the job may use, the preferred one first. */
  allowed: readonly string[];
  job: AiJobDefinition;
  /** Names the job in configuration and policy revisions. */
  revisionName: string;
  /** Take a dated release of the requested model as that model. */
  acceptReleases?: boolean;
}) {
  const { connections, allowed, job, revisionName, acceptReleases } = options;
  const jobs = createAiJobRegistry([job]);
  const entries = connections.map(({ provider }) => entryOf(provider));
  const regions = [...new Set(entries.map(({ region }) => region))];
  const destinations = entries.map(({ destination }) => destination);
  const policy: AiRoutingPolicy = {
    version: `${revisionName}-policy/v1`,
    platformProviders: allowed,
    jobProviderOrder: { [`${job.type}/${job.version}`]: allowed },
    approvedRegions: regions,
  };

  return async function run(request: {
    actorId: string;
    organizationId: string | null;
    /** Server-resolved context; never sent to the provider as it is. */
    domain: unknown;
    input: unknown;
    operationSeed: string;
    claim: ClaimDispatch;
  }) {
    let claimed = false;
    let receipt: { artifactDigest: string } | undefined;
    let reason: PlatformJobError['reason'];
    let actualModel: string | undefined;
    // Keeps what went wrong; the gateway reports only that something did.
    const observe = ({ provider, model }: ConnectedProvider): AiProvider => ({
      name: provider.name,
      async complete(input) {
        try {
          const completion = await provider.complete(input);
          // Until the output is accepted, it could not be used.
          reason = 'unusable';
          actualModel = completion.model;
          return acceptReleases && isReleaseOf(model, completion.model)
            ? { ...completion, model }
            : completion;
        } catch (error) {
          reason = error instanceof AiProviderError ? error.code : undefined;
          throw error;
        }
      },
    });
    const providers = createAiProviderRegistry(
      connections.map((connection, preference) => {
        const { provider, model } = connection;
        const entry = entryOf(provider);
        return {
          providerId: provider.name,
          connectionId: 'platform-' + provider.name,
          accountId: 'platform',
          model,
          acceptedActualModels: [model],
          adapterVersion: `${provider.name}-${entry.protocol}/v1`,
          configurationRevision: `${revisionName}-${provider.name}-v1`,
          endpoint: entry.destination + entry.path,
          destination: entry.destination,
          regions: [entry.region],
          organizationIds: '*',
          platformApproved: true,
          active: true,
          healthy: true,
          credentialsConfigured: true,
          capabilities: [
            {
              capability: 'text.generate',
              outputProfiles: [job.requirements.outputProfile],
              executionModes: ['synchronous'],
              maximumOutputTokens: 12_000,
              maximumContextCharacters: 64_000,
            },
          ],
          preference,
          adapter: createAiProviderAdapter(observe(connection)),
        };
      }),
    );
    const now = Date.now();
    const authority: VerifiedAiJobAuthority = {
      actorId: request.actorId,
      organizationId: request.organizationId,
      purpose: 'external_generation',
      permissions: [job.requiredPermission],
      allowedDestinations: destinations,
      approvedRegions: regions,
      grantRevision: `${revisionName}-grant/v1`,
      expiresAt: now + 5 * 60 * 1000,
      now,
      domain: request.domain,
    };
    let selected: AiProviderRegistration | undefined;
    const environment: AiJobExecutionEnvironment = {
      jobs,
      providers,
      policy,
      dispatchStore: {
        async claim(operationKey, requestDigest) {
          if (!selected) return null;
          claimed = await request.claim({
            operationKey,
            requestDigest,
            provider: selected.providerId,
            model: selected.model,
          });
          if (!claimed) return null;
          return {
            operationKey,
            requestDigest,
            configurationRevision: selected.configurationRevision,
            currency: 'USD',
            reservedMicros: 0,
            state: 'submitted',
            revision: 1,
            actualMicros: null,
          };
        },
        async markUncertain() {
          // The domain's record stays submitted until it settles it.
        },
        recordReceipt(_claim, value) {
          receipt = value;
          return Promise.resolve();
        },
      },
    };
    try {
      const admission = await prepareAiJobAdmission(
        environment,
        {
          type: job.type,
          version: job.version,
          input: request.input,
          idempotencyKey: request.operationSeed,
        },
        authority,
      );
      selected = admission.route.selected;
      const result = await executeAdmittedAiJob<Output>(environment, admission);
      if (!receipt) throw new PlatformJobError(true, undefined, false);
      return {
        output: result.output,
        operationKey: result.operationKey,
        artifactDigest: receipt.artifactDigest,
        provider: result.provenance.provider,
        model: actualModel ?? result.provenance.actualModel,
        usage: result.provenance.usage,
      };
    } catch (error) {
      if (error instanceof PlatformJobError) throw error;
      throw new PlatformJobError(claimed, reason, error instanceof AiJobError);
    }
  };
}

/** The providers Launch Studio and writing help may use. */
export const staffWritingProviders = ['gloo', 'openai'] as const;

/** The provider and model set for the platform, or none when unconfigured. */
export function loadPlatformProvider(
  environment: NodeJS.ProcessEnv = process.env,
): ConnectedProvider | undefined {
  const provider = loadAiProvider(environment);
  if (!provider) return undefined;
  const { modelVariable } = entryOf(provider);
  const model = modelVariable && environment[modelVariable];
  return model ? { provider, model } : undefined;
}
