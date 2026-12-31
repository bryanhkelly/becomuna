import { z } from 'zod';
import { semanticDigest } from './foundation/semantic-identity.js';
import { defineAiJob } from './modules/ai/job-registry.js';
import type { AiProvider } from './modules/ai/provider.js';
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
import {
  createPlatformJobRunner,
  loadPlatformProvider,
  PlatformJobError,
  staffWritingProviders,
} from './platform-assistant.js';

const PERMISSION = 'converse_launch_assistant';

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

/** Launch Studio's replies, through the shared platform job runner. */
export function createLaunchConversationAssistant(
  provider: AiProvider,
  model: string,
): LaunchConversationAssistant {
  const run = createPlatformJobRunner<ConversationReply>({
    connections: [{ provider, model }],
    allowed: staffWritingProviders,
    job: launchConversationJob,
    revisionName: 'launch-conversation',
  });
  return {
    provider: provider.name,
    model,
    async reply({ actorId, organizationId, context, operationSeed, claim }) {
      const task = prepareConversationTask(context);
      try {
        const { output, operationKey, artifactDigest, ...result } = await run({
          actorId,
          organizationId,
          domain: context,
          input: {
            launchId: context.launchId,
            workstream: context.workstream,
            baseBriefRevision: context.baseBriefRevision,
            taskDigest: task.taskDigest,
          },
          operationSeed,
          claim,
        });
        return {
          reply: output,
          operationKey,
          artifactDigest,
          model: result.model,
        };
      } catch (error) {
        if (!(error instanceof PlatformJobError)) throw error;
        throw new LaunchAssistantError(
          error.dispatched
            ? 'uncertain'
            : error.denied
              ? 'unavailable'
              : 'not_dispatched',
        );
      }
    },
  };
}

/** The platform assistant from the environment, or none when unconfigured. */
export function loadLaunchConversationAssistant(
  environment: NodeJS.ProcessEnv = process.env,
): LaunchConversationAssistant | undefined {
  const configured = loadPlatformProvider(environment);
  return configured
    ? createLaunchConversationAssistant(configured.provider, configured.model)
    : undefined;
}
