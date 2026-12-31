import { extractDocxDocument } from './modules/content-intelligence/docx-document-engine.js';
import { DOCX_MEDIA_TYPE } from './modules/content-intelligence/document-extraction.js';
import type { AiProvider } from './modules/ai/provider.js';
import {
  prepareWritingTask,
  writingHelpJob,
  type WritingDraft,
} from './modules/ai/writing-help-task.js';
import {
  WritingHelpError,
  type ReadDocumentText,
  type WritingAssistant,
  type WritingFailure,
} from './modules/ai/writing-help-service.js';
import { retrieveObject } from './modules/files/retrieve-object.js';
import type { FileStorage } from './modules/files/storage.js';
import {
  createPlatformJobRunner,
  loadPlatformProvider,
  PlatformJobError,
  staffWritingProviders,
} from './platform-assistant.js';

/** What the provider said, as something a person can act on. */
const failures: Partial<
  Record<NonNullable<PlatformJobError['reason']>, WritingFailure>
> = {
  refused: 'refused',
  rate_limited: 'busy',
  denied: 'unavailable',
  invalid_request: 'unavailable',
  incomplete: 'unusable',
  unusable: 'unusable',
};

/** Writing help, through the shared platform job runner. */
export function createWritingAssistant(
  provider: AiProvider,
  model: string,
): WritingAssistant {
  const run = createPlatformJobRunner<WritingDraft>({
    connections: [{ provider, model }],
    allowed: staffWritingProviders,
    job: writingHelpJob,
    revisionName: 'writing-help',
  });
  return {
    provider: provider.name,
    async write({ actorId, organizationId, context, claim }) {
      try {
        const result = await run({
          actorId,
          organizationId,
          domain: context,
          input: {
            requestId: context.requestId,
            taskDigest: prepareWritingTask(context).taskDigest,
          },
          operationSeed: context.requestId,
          claim,
        });
        return {
          draft: result.output,
          operationKey: result.operationKey,
          artifactDigest: result.artifactDigest,
          usage: result.usage,
        };
      } catch (error) {
        const known =
          error instanceof PlatformJobError
            ? !error.dispatched
              ? 'unavailable'
              : error.reason && failures[error.reason]
            : undefined;
        throw new WritingHelpError(known ?? 'uncertain');
      }
    },
  };
}

/** Writing help from the environment, or none when no provider is set. */
export function loadWritingAssistant(
  environment: NodeJS.ProcessEnv = process.env,
): WritingAssistant | undefined {
  const configured = loadPlatformProvider(environment);
  return configured
    ? createWritingAssistant(configured.provider, configured.model)
    : undefined;
}

const longestFile = 10 * 1024 * 1024;

/** Reads the words of a stored Word or plain text file; nothing else yet. */
export function createDocumentTextReader(
  storage: FileStorage,
): ReadDocumentText {
  return async (file) => {
    const word = file.contentType === DOCX_MEDIA_TYPE;
    if ((!word && file.contentType !== 'text/plain') || file.size > longestFile)
      return null;
    const bytes = await retrieveObject(storage, file, longestFile);
    try {
      return word
        ? extractDocxDocument(bytes)
            .units.map((unit) => unit.text)
            .join('\n\n')
        : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      // A damaged file, one with macros, or text in another encoding.
      return null;
    }
  };
}
