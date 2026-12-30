import { unwrap } from './api.js';
import { isPersonalContext } from './personal-context.js';
import { useOptionalSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** Records matching the text, in the organization the person is working in. */
export function useRecordSearch(query: string) {
  const { client, headers, scopeKey, session } = useScopedSdk();
  const organizationId = session?.workspace.organizationId ?? undefined;
  return useOptionalSdkQuery(
    // The search is for the person signed in, never for someone they act for.
    query.length >= 2 && query.length <= 80 && isPersonalContext(session),
    `${scopeKey}:record-search:${organizationId ?? ''}:${query.toLocaleLowerCase()}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/record-search', {
          headers,
          signal,
          params: {
            query: { query, ...(organizationId ? { organizationId } : {}) },
          },
        }),
      ),
  );
}
