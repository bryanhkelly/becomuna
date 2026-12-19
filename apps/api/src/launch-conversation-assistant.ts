import { z } from 'zod';
import { semanticDigest } from './foundation/semantic-identity.js';
import { loadAiProvider } from './modules/ai/configuration.js';
import {
  AiJobError,
  type VerifiedAiJobAuthority,
} from './modules/ai/job-contracts.js';
import { executeAiJob } from './modules/ai/job-gateway.js';
import { createAiJobRegistry, defineAiJob } from './modules/ai/job-registry.js';
import type { AiProvider } from './modules/ai/provider.js';
import {
  createAiProviderAdapter,
  createAiProviderRegistry,
} from './modules/ai/provider-registry.js';
import type { AiRoutingPolicy } from './modules/ai/routing.js';
import {
  LaunchAssistantError,
  type LaunchConversationAssistant,
} from './modules/launch/conversation-service.js';
import {
  conversationSchema,
  prepareConversationTask,
  validateConversationOutput,
  type ConversationContext,
  type ConversationReply,
} from './modules/launch/conversation-task.js';
import { workstreamKeys } from './modules/launch/workspace-contracts.js';

const PERMISSION = 'converse_launch_assistant';
const GRANT_REVISION = 'launch-conversation-grant/v1';

const requirements = {
  capability: 'text.generate',
  outputProfile: conversationSchema,
  executionMode: 'synchronous',
  maximumOutputTokens: 2000,
  minimumContextCharacters: 32000,
} as const;
const identity = {
  type: 'launch.conversation',
  version: 'v1',
  ownerDomain: 'launch',
  requirements,
  lane: 'interactive',
  requiredPermission: PERMISSION,
  correctionPolicy: { maximumAttempts: 0 },
} as const;

const inputSchema = z.strictObject({
  launchId: z.uuid(),
  workstream: z.enum(workstreamKeys),
  baseBriefRevision: z.number().int().nonnegative(),
  taskDigest: z.string().regex(/^[a-f0-9]{64}$/),
});

/**
 * The conversation context is resolved server-side from the launch the
 * person is authorized for; the submission only names its digest.
 */
export const launchConversationJob = defineAiJob({
  ...identity,
  definitionDigest: semanticDigest('ai-job-definition/v1', [], identity),
  inputSchema,
  prepare(input, { authority }) {
    const context = authority.domain as ConversationContext;
    if (
      context.launchId !== input.launchId ||
      context.workstream !== input.workstream ||
      context.baseBriefRevision !== input.baseBriefRevision
    ) {
      throw new Error('Launch conversation authority mismatch');
    }
    const task = prepareConversationTask(context);
    if (task.taskDigest !== input.taskDigest) {
      throw new Error('Launch conversation snapshot mismatch');
    }
    return {
      request: task.request,
      requestDigest: task.taskDigest,
      validate: (text) => validateConversationOutput(task, text),
    };
  },
});

const GLOO_DESTINATION = 'https://platform.ai.gloo.com';
const OPENAI_DESTINATION = 'https://api.openai.com';
const REGION = 'us';

/**
 * One platform-configured provider, reached only from the server. The routing
 * policy names the providers this job may use; there is no fallback between
 * them and no caller-selected model.
 */
export function createLaunchConversationAssistant(
  provider: AiProvider,
  model: string,
): LaunchConversationAssistant {
  const destination =
    provider.name === 'gloo' ? GLOO_DESTINATION : OPENAI_DESTINATION;
  const registration = {
    providerId: provider.name,
    connectionId: 'platform-' + provider.name,
    accountId: 'platform',
    model,
    acceptedActualModels: [model],
    adapterVersion: provider.name + '-responses/v1',
    configurationRevision: 'launch-conversation-' + provider.name + '-v1',
    endpoint:
      provider.name === 'gloo'
        ? 'https://platform.ai.gloo.com/ai/v2/guarded/responses'
        : 'https://api.openai.com/v1/responses',
    destination,
    regions: [REGION],
    organizationIds: '*' as const,
    platformApproved: true,
    active: true,
    healthy: true,
    credentialsConfigured: true,
    capabilities: [
      {
        capability: 'text.generate' as const,
        outputProfiles: [conversationSchema],
        executionModes: ['synchronous' as const],
        maximumOutputTokens: 4000,
        maximumContextCharacters: 64000,
      },
    ],
    preference: 0,
    adapter: createAiProviderAdapter(provider),
  };
  const providers = createAiProviderRegistry([registration]);
  const jobs = createAiJobRegistry([launchConversationJob]);
  const policy: AiRoutingPolicy = {
    version: 'launch-conversation-policy/v1',
    platformProviders: ['gloo', 'openai'],
    jobProviderOrder: { 'launch.conversation/v1': ['gloo', 'openai'] },
    approvedRegions: [REGION],
  };

  return {
    provider: provider.name,
    model,
    async reply({ actorId, organizationId, context, operationSeed, claim }) {
      const task = prepareConversationTask(context);
      let claimed = false;
      let receipt: { artifactDigest: string } | undefined;
      const now = Date.now();
      const authority: VerifiedAiJobAuthority = {
        actorId,
        organizationId,
        purpose: 'external_generation',
        permissions: [PERMISSION],
        allowedDestinations: [destination],
        approvedRegions: [REGION],
        grantRevision: GRANT_REVISION,
        expiresAt: now + 5 * 60 * 1000,
        now,
        domain: context,
      };
      try {
        const result = await executeAiJob<ConversationReply>(
          {
            jobs,
            providers,
            policy,
            dispatchStore: {
              async claim(operationKey, requestDigest) {
                claimed = await claim({
                  operationKey,
                  requestDigest,
                  provider: provider.name,
                  model,
                });
                if (!claimed) return null;
                return {
                  operationKey,
                  requestDigest,
                  configurationRevision: registration.configurationRevision,
                  currency: 'USD',
                  reservedMicros: 0,
                  state: 'submitted',
                  revision: 1,
                  actualMicros: null,
                };
              },
              async markUncertain() {
                // The reply stays submitted until settled as uncertain.
              },
              recordReceipt(_claim, value) {
                receipt = value;
                return Promise.resolve();
              },
            },
          },
          {
            type: 'launch.conversation',
            version: 'v1',
            input: {
              launchId: context.launchId,
              workstream: context.workstream,
              baseBriefRevision: context.baseBriefRevision,
              taskDigest: task.taskDigest,
            },
            idempotencyKey: operationSeed,
          },
          authority,
        );
        if (!receipt) throw new LaunchAssistantError('uncertain');
        return {
          reply: result.output,
          operationKey: result.operationKey,
          artifactDigest: receipt.artifactDigest,
          model: result.provenance.actualModel,
        };
      } catch (error) {
        if (error instanceof LaunchAssistantError) throw error;
        if (claimed) throw new LaunchAssistantError('uncertain');
        throw new LaunchAssistantError(
          error instanceof AiJobError ? 'unavailable' : 'not_dispatched',
        );
      }
    },
  };
}

/** The platform assistant from the environment, or none when unconfigured. */
export function loadLaunchConversationAssistant(
  environment: NodeJS.ProcessEnv = process.env,
): LaunchConversationAssistant | undefined {
  const provider = loadAiProvider(environment);
  if (!provider) return undefined;
  const model =
    provider.name === 'gloo'
      ? environment['GLOO_MODEL']
      : environment['OPENAI_MODEL'];
  return model ? createLaunchConversationAssistant(provider, model) : undefined;
}
