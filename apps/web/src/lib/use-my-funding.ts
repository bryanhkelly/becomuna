import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** Funding a sponsor gave this person, or a child they have authority over. */
export function useMyFunding() {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(`${scopeKey}:my-funding`, (signal) =>
    iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/me/funding', {
            headers,
            signal,
            params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
          }),
        ),
      { signal },
    ),
  );
}
