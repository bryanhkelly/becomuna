import { iterateCollection, type paths } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

export type ReportCardGrade =
  paths['/api/v1/report-card-grades']['get']['responses'][200]['content']['application/json']['items'][number];
export type LearnerCredential =
  paths['/api/v1/my-learning/credentials']['get']['responses'][200]['content']['application/json']['items'][number];

/** Finalized report card grades the learner may read in one operation. */
export function useReportCardGrades(operationId: string, learnerId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:report-card:${operationId}:${learnerId}`,
    (signal) =>
      iterateCollection<ReportCardGrade>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/report-card-grades', {
              headers,
              signal,
              params: {
                query: {
                  operationId,
                  learnerId,
                  limit: 50,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 20, signal },
      ),
  );
}

/** Certificates and badges one organization issued to the learner. */
export function useLearnerCredentials(
  issuerId: string,
  operationId?: string,
  learnerId?: string,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:credentials:${issuerId}:${operationId ?? ''}:${learnerId ?? ''}`,
    (signal) =>
      iterateCollection<LearnerCredential>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/my-learning/credentials', {
              headers,
              signal,
              params: {
                query: {
                  issuerId,
                  ...(operationId ? { operationId } : {}),
                  ...(learnerId ? { learnerId } : {}),
                  limit: 50,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 20, signal },
      ),
  );
}

/** The programs whose records of a child the guardian may read. */
export function useChildRecordPrograms(learnerId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:child-record-programs:${learnerId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/children/{learnerId}/record-programs', {
          headers,
          signal,
          params: { path: { learnerId } },
        }),
      ),
  );
}
