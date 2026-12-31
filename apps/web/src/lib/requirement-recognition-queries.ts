import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

export function useEnrollmentRecognitions(enrollmentId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:enrollment:${enrollmentId}:recognitions`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/enrollments/{enrollmentId}/recognitions', {
          headers,
          signal,
          params: { path: { enrollmentId } },
        }),
      ),
  );
}

export function useRecognitionRequests(
  operationId: string,
  cursor: string | null,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:recognition-requests:${operationId}:${cursor ?? ''}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/operations/{operationId}/recognition-requests',
          {
            headers,
            signal,
            params: {
              path: { operationId },
              query: cursor ? { cursor } : {},
            },
          },
        ),
      ),
  );
}
