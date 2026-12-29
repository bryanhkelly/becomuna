import {
  iterateCollection,
  type CollectionResult,
  type paths,
} from '@becomuna/sdk';
import { unwrap } from './api.js';
import { defineSdkResource } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

type Transcript =
  paths['/api/v1/academic-transcripts']['get']['responses'][200]['content']['application/json']['items'][number];
type TranscriptCollection = CollectionResult<Transcript>;

const transcripts = defineSdkResource<
  [operationId: string, limit: number, learnerId: string],
  TranscriptCollection
>('academic-transcripts');

/** Every transcript the reader may see here, or one learner's. */
export function useAcademicTranscripts(
  operationId: string,
  limit: number,
  learnerId = '',
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return transcripts.use(
    scopeKey,
    [operationId, limit, learnerId],
    async (signal) => {
      if (!operationId) throw new Error('Select an operation workspace first.');
      return iterateCollection<Transcript>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/academic-transcripts', {
              headers,
              signal,
              params: {
                query: {
                  operationId,
                  limit,
                  ...(learnerId ? { learnerId } : {}),
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 10, signal },
      );
    },
  );
}
