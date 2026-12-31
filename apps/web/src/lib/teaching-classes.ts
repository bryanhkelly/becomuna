import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { useOptionalSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** The classes the signed-in person teaches. */
export function useTeachingClasses(enabled = true) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    enabled,
    `${scopeKey}:teaching-classes`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/teaching-classes', {
              headers,
              signal,
              params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
}
