import { loadAiProvider } from './modules/ai/configuration.js';
import {
  AiJobError,
  type VerifiedAiJobAuthority,
} from './modules/ai/job-contracts.js';
import { executeAiJob } from './modules/ai/job-gateway.js';
import {
  createAiJobRegistry,
  type AiJobDefinition,
} from './modules/ai/job-registry.js';
import { AiProviderError, type AiProvider } from './modules/ai/provider.js';
import {
  createAiProviderAdapter,
  createAiProviderRegistry,
} from './modules/ai/provider-registry.js';
import type { AiRoutingPolicy } from './modules/ai/routing.js';

const GLOO_DESTINATION = 'https://platform.ai.gloo.com';
const OPENAI_DESTINATION = 'https://api.openai.com';
const REGION = 'us';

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
 * Runs one registered text job on the platform-configured provider, reached
 * only from the server and only through the shared job gateway. The routing
 * policy names the providers the job may use; there is no fallback between
 * them and no caller-selected model. The consuming domain keeps the durable
 * record: its claim commits before the provider is called.
 */
export function createPlatformJobRunner<Output>(options: {
  provider: AiProvider;
  model: string;
  job: AiJobDefinition;
  /** Names the job in configuration and policy revisions. */
  revisionName: string;
}) {
  const { provider, model, job, revisionName } = options;
  const gloo = provider.name === 'gloo';
  const destination = gloo ? GLOO_DESTINATION : OPENAI_DESTINATION;
  const configurationRevision = `${revisionName}-${provider.name}-v1`;
  const jobs = createAiJobRegistry([job]);
  const policy: AiRoutingPolicy = {
    version: `${revisionName}-policy/v1`,
    platformProviders: ['gloo', 'openai'],
    jobProviderOrder: { [`${job.type}/${job.version}`]: ['gloo', 'openai'] },
    approvedRegions: [REGION],
  };

  return async function run(request: {
    actorId: string;
    organizationId: string;
    /** Server-resolved context; never sent to the provider as it is. */
    domain: unknown;
    input: unknown;
    operationSeed: string;
    claim: ClaimDispatch;
  }) {
    let claimed = false;
    let receipt: { artifactDigest: string } | undefined;
    let reason: PlatformJobError['reason'];
    // Keeps what went wrong; the gateway reports only that something did.
    const observed: AiProvider = {
      name: provider.name,
      async complete(input) {
        try {
          const completion = await provider.complete(input);
          // Until the output is accepted, it could not be used.
          reason = 'unusable';
          return completion;
        } catch (error) {
          reason = error instanceof AiProviderError ? error.code : undefined;
          throw error;
        }
      },
    };
    const providers = createAiProviderRegistry([
      {
        providerId: provider.name,
        connectionId: 'platform-' + provider.name,
        accountId: 'platform',
        model,
        acceptedActualModels: [model],
        adapterVersion: provider.name + '-responses/v1',
        configurationRevision,
        endpoint: gloo
          ? `${GLOO_DESTINATION}/ai/v2/guarded/responses`
          : `${OPENAI_DESTINATION}/v1/responses`,
        destination,
        regions: [REGION],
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
            maximumOutputTokens: 4000,
            maximumContextCharacters: 64000,
          },
        ],
        preference: 0,
        adapter: createAiProviderAdapter(observed),
      },
    ]);
    const now = Date.now();
    const authority: VerifiedAiJobAuthority = {
      actorId: request.actorId,
      organizationId: request.organizationId,
      purpose: 'external_generation',
      permissions: [job.requiredPermission],
      allowedDestinations: [destination],
      approvedRegions: [REGION],
      grantRevision: `${revisionName}-grant/v1`,
      expiresAt: now + 5 * 60 * 1000,
      now,
      domain: request.domain,
    };
    try {
      const result = await executeAiJob<Output>(
        {
          jobs,
          providers,
          policy,
          dispatchStore: {
            async claim(operationKey, requestDigest) {
              claimed = await request.claim({
                operationKey,
                requestDigest,
                provider: provider.name,
                model,
              });
              if (!claimed) return null;
              return {
                operationKey,
                requestDigest,
                configurationRevision,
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
        },
        {
          type: job.type,
          version: job.version,
          input: request.input,
          idempotencyKey: request.operationSeed,
        },
        authority,
      );
      if (!receipt) throw new PlatformJobError(true, undefined, false);
      return {
        output: result.output,
        operationKey: result.operationKey,
        artifactDigest: receipt.artifactDigest,
        model: result.provenance.actualModel,
        usage: result.provenance.usage,
      };
    } catch (error) {
      if (error instanceof PlatformJobError) throw error;
      throw new PlatformJobError(claimed, reason, error instanceof AiJobError);
    }
  };
}

/** The provider and model set for the platform, or none when unconfigured. */
export function loadPlatformProvider(
  environment: NodeJS.ProcessEnv = process.env,
): { provider: AiProvider; model: string } | undefined {
  const provider = loadAiProvider(environment);
  if (!provider) return undefined;
  const model =
    provider.name === 'gloo'
      ? environment['GLOO_MODEL']
      : environment['OPENAI_MODEL'];
  return model ? { provider, model } : undefined;
}
