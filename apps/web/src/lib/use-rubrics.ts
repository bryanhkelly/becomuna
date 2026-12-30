import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { classRubricsKey, itemRubricScoresKey } from './class-grade-queries.js';
import { useOptionalSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** The rubric of each piece of work in a class, for its teacher. */
export function useClassRubrics(classId: string, enabled = true) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    enabled,
    classRubricsKey(scopeKey, classId),
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/rubrics', {
              headers,
              signal,
              params: {
                path: { classId },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 20, signal },
      ),
  );
}

/** Criterion scores of each learner's latest result for one piece of work. */
export function useItemRubricScores(
  classId: string,
  itemId: string | undefined,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    itemId !== undefined,
    itemRubricScoresKey(scopeKey, classId, itemId ?? ''),
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/classes/{classId}/gradebook-items/{itemId}/rubric-scores',
              {
                headers,
                signal,
                params: {
                  path: { classId, itemId: itemId ?? '' },
                  query: { limit: 50, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: 20, signal },
      ),
  );
}

/** What a learner's work is scored on, with their released scores. */
export function useLearnerRubrics(classId: string, learnerId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    Boolean(learnerId),
    `${scopeKey}:learner-rubrics:${classId}:${learnerId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/learners/{learnerId}/classes/{classId}/rubrics',
              {
                headers,
                signal,
                params: {
                  path: { learnerId, classId },
                  query: { limit: 50, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: 4, signal },
      ),
  );
}
