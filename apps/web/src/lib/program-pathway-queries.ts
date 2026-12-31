import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import type { Pathway, ProgressStatus } from './program-pathway.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** Every program of the signed-in person and of those they enroll for. */
export function useMyProgramPathways() {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(`${scopeKey}:my-program-pathways`, (signal) =>
    iterateCollection<Pathway>(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/me/program-pathways', {
            headers,
            signal,
            params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
          }),
        ),
      { signal },
    ),
  );
}

export function useEnrollmentPathway(enrollmentId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:enrollment:${enrollmentId}:pathway`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/enrollments/{enrollmentId}/pathway', {
          headers,
          signal,
          params: { path: { enrollmentId } },
        }),
      ),
  );
}

export function usePathwaySetup(deploymentId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:deployment:${deploymentId}:pathway`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/deployments/{deploymentId}/pathway', {
          headers,
          signal,
          params: { path: { deploymentId } },
        }),
      ),
  );
}

export function useProgramProgress(
  deploymentId: string,
  status: ProgressStatus | undefined,
  cursor: string | undefined,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:deployment:${deploymentId}:program-progress:${status ?? ''}:${cursor ?? ''}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/deployments/{deploymentId}/program-progress',
          {
            headers,
            signal,
            params: {
              path: { deploymentId },
              query: {
                ...(status ? { status } : {}),
                ...(cursor ? { cursor } : {}),
              },
            },
          },
        ),
      ),
  );
}
