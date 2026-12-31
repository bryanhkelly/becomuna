import { z } from 'zod';
import { semanticDigest } from './foundation/semantic-identity.js';
import {
  connectTextProvider,
  textProviderConnections,
} from './modules/ai/configuration.js';
import { defineAiJob } from './modules/ai/job-registry.js';
import { isTextProviderName } from './modules/ai/provider-catalog.js';
import {
  answerProfile,
  AskOutputError,
  planProfile,
  type AskTask,
} from './modules/assistant/ask-task.js';
import {
  AskStepError,
  type AskProviders,
} from './modules/assistant/service.js';
import {
  createPlatformJobRunner,
  PlatformJobError,
} from './platform-assistant.js';

interface AskJobDomain {
  turnId: string;
  task: AskTask<unknown>;
  /** Why the output was refused, for operators. */
  refused?: string;
}

const permission = 'ask_about_own_records';

function askJob(type: string, outputProfile: string) {
  const identity = {
    type,
    version: 'v1',
    ownerDomain: 'assistant',
    requirements: {
      capability: 'text.generate',
      outputProfile,
      executionMode: 'synchronous',
      maximumOutputTokens: 4000,
      minimumContextCharacters: 60_000,
    },
    lane: 'interactive',
    requiredPermission: permission,
    allowsNoOrganization: true,
    correctionPolicy: { maximumAttempts: 0 },
  } as const;
  return defineAiJob({
    ...identity,
    definitionDigest: semanticDigest('ai-job-definition/v1', [], identity),
    /** The submission names only the digest of the server-resolved task. */
    inputSchema: z.strictObject({
      turnId: z.uuid(),
      taskDigest: z.string().regex(/^[a-f0-9]{64}$/),
    }),
    prepare(input, { authority }) {
      const domain = authority.domain as AskJobDomain;
      const { task } = domain;
      if (
        domain.turnId !== input.turnId ||
        task.taskDigest !== input.taskDigest
      )
        throw new Error('Ask snapshot mismatch');
      return {
        request: task.request,
        requestDigest: task.taskDigest,
        validate(text) {
          try {
            return task.validate(text);
          } catch (error) {
            domain.refused =
              error instanceof AskOutputError ? error.reason : 'invalid';
            throw error;
          }
        },
      };
    },
  });
}

const steps = {
  understand: askJob('ask.understand', planProfile),
  answer: askJob('ask.answer', answerProfile),
} as const;

/** What the provider said, as something a person can act on. */
const failures: Partial<
  Record<NonNullable<PlatformJobError['reason']>, AskStepError['failure']>
> = {
  refused: 'refused',
  rate_limited: 'busy',
  denied: 'unavailable',
  invalid_request: 'unavailable',
  incomplete: 'unusable',
  unusable: 'unusable',
};

/**
 * Ask's way to a provider: the shared platform job runner, with the provider
 * and model stored in Ask's settings and the keys set on the server. Only the
 * chosen provider is connected, so no other can step in.
 */
export function createAskProviders(
  environment: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): AskProviders {
  return {
    list: () => textProviderConnections(environment),
    async run<Output>({
      provider,
      model,
      step,
      actorId,
      organizationId,
      turnId,
      task,
      claim,
    }: Parameters<AskProviders['run']>[0]) {
      const connection = isTextProviderName(provider)
        ? connectTextProvider(provider, model, environment, request)
        : undefined;
      if (!connection)
        throw new AskStepError('unavailable', 'not_connected', false);
      const domain: AskJobDomain = { turnId, task };
      try {
        const result = await createPlatformJobRunner<Output>({
          connections: [connection],
          allowed: [provider],
          job: steps[step],
          revisionName: `ask-${step}`,
          acceptReleases: true,
        })({
          actorId,
          organizationId,
          domain,
          input: { turnId, taskDigest: task.taskDigest },
          operationSeed: `${turnId}:${step}`,
          claim,
        });
        return {
          output: result.output,
          model: result.model,
          artifactDigest: result.artifactDigest,
          usage: result.usage,
        };
      } catch (error) {
        if (!(error instanceof PlatformJobError))
          throw new AskStepError('uncertain', 'unknown', true);
        if (!error.dispatched)
          throw new AskStepError(
            'unavailable',
            error.denied ? 'not_routed' : 'not_sent',
            false,
          );
        throw new AskStepError(
          (error.reason && failures[error.reason]) ?? 'uncertain',
          domain.refused ?? error.reason ?? 'unknown',
          true,
        );
      }
    },
  };
}
