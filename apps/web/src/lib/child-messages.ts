import { iterateCollection } from '@becomuna/sdk';
import { apiHeaders, unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** Conversations between staff and a child that a guardian may read. */
export function useChildThreads(learnerId: string) {
  const { client, context, scopeKey } = useScopedSdk();
  return useSdkQuery(`${scopeKey}:child-threads:${learnerId}`, (signal) =>
    iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/dependents/{learnerId}/message-threads', {
            headers: apiHeaders(context),
            signal,
            params: {
              path: { learnerId },
              query: { limit: 50, ...(cursor ? { cursor } : {}) },
            },
          }),
        ),
      { signal },
    ),
  );
}

export function useChildMessages(learnerId: string, threadId: string) {
  const { client, context, scopeKey } = useScopedSdk();
  return useSdkQuery(`${scopeKey}:child-messages:${threadId}`, (signal) =>
    iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET(
            '/api/v1/dependents/{learnerId}/message-threads/{threadId}/messages',
            {
              headers: apiHeaders(context),
              signal,
              params: {
                path: { learnerId, threadId },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            },
          ),
        ),
      { signal },
    ),
  );
}
