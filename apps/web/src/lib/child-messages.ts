import { iterateCollection } from '@becomuna/sdk';
import { apiHeaders, unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** Conversations between staff and a child that a guardian may read. */
export function useChildThreads(learnerId: string | undefined) {
  const { client, context, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:child-threads:${learnerId ?? 'none'}`,
    async (signal) =>
      learnerId
        ? iterateCollection(
            async (cursor) =>
              unwrap(
                await client.GET(
                  '/api/v1/dependents/{learnerId}/message-threads',
                  {
                    headers: apiHeaders(context),
                    signal,
                    params: {
                      path: { learnerId },
                      query: { limit: 50, ...(cursor ? { cursor } : {}) },
                    },
                  },
                ),
              ),
            { signal },
          )
        : undefined,
    { retainOnTransientError: true },
  );
}

export function useChildMessages(
  learnerId: string | undefined,
  threadId: string | undefined,
) {
  const { client, context, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:child-messages:${learnerId ?? 'none'}:${threadId ?? 'none'}`,
    async (signal) =>
      learnerId && threadId
        ? iterateCollection(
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
          )
        : undefined,
    { retainOnTransientError: true },
  );
}
