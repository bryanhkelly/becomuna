import { iterateCollection } from '@becomuna/sdk';
import { requestErrorMessage } from './api-error.js';
import { unwrap } from './api.js';
import { useOptionalSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/**
 * Role assignments for choosing a responsibility by name. With a Class, the
 * Class's own staff are read, which a teacher of the Class may do without
 * organization directory access; otherwise the organization directory.
 */
export function useRoleAssignments(
  organizationId: string | undefined,
  classId?: string,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  const query = useOptionalSdkQuery(
    Boolean(classId || organizationId),
    `${scopeKey}:role-assignments:${classId ? `class:${classId}` : (organizationId ?? '')}`,
    (signal) =>
      classId
        ? iterateCollection(
            async (cursor) =>
              unwrap(
                await client.GET('/api/v1/classes/{classId}/role-candidates', {
                  headers,
                  signal,
                  params: {
                    path: { classId },
                    query: { limit: 99, ...(cursor ? { cursor } : {}) },
                  },
                }),
              ),
            { maxPages: 10, signal },
          )
        : iterateCollection(
            async (cursor) =>
              unwrap(
                await client.GET(
                  '/api/v1/organizations/{organizationId}/role-assignments',
                  {
                    headers,
                    signal,
                    params: {
                      path: { organizationId: organizationId ?? '' },
                      query: { limit: 99, ...(cursor ? { cursor } : {}) },
                    },
                  },
                ),
              ),
            { maxPages: 10, signal },
          ),
  );
  const error =
    query.error != null
      ? requestErrorMessage(
          query.error,
          'Role assignments could not be loaded.',
        )
      : !classId && !organizationId
        ? 'Role assignments are read from your organization directory, which this workspace cannot read.'
        : query.data && !query.data.complete
          ? 'Additional role assignments may exist beyond those returned.'
          : undefined;
  return { rows: query.data?.items ?? [], loading: query.loading, error };
}
