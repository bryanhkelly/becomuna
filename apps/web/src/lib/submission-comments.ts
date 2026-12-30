import { iterateCollection, type paths } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { useOptionalSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

type Collection<P extends keyof paths> = paths[P] extends {
  get: {
    responses: { 200: { content: { 'application/json': { items: infer I } } } };
  };
}
  ? I extends readonly (infer Row)[]
    ? Row
    : never
  : never;
export type StaffComment =
  Collection<'/api/v1/classes/{classId}/submission-revisions/{revisionId}/comments'>;
export type LearnerComment =
  Collection<'/api/v1/learners/{learnerId}/classes/{classId}/submission-comments'>;

/** Teachers' comments shown to a learner, and to a guardian who reads grades. */
export function useLearnerComments(classId: string, learnerId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    Boolean(learnerId),
    `${scopeKey}:learner-submission-comments:${classId}:${learnerId}`,
    (signal) =>
      iterateCollection<LearnerComment>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/learners/{learnerId}/classes/{classId}/submission-comments',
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
