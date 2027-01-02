import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { defineSdkResource, type QueryResult } from './query.js';
import type { AskConversation } from './ask.js';
import type { paths } from '@becomuna/sdk';
import { useScopedSdk } from './use-scoped-sdk.js';

type AskStatus =
  paths['/api/v1/me/ask']['get']['responses'][200]['content']['application/json'];
type AskConversations =
  paths['/api/v1/me/ask/conversations']['get']['responses'][200]['content']['application/json'];
type AskCurrent =
  paths['/api/v1/me/ask/current']['get']['responses'][200]['content']['application/json'];

const askStatusResource = defineSdkResource<[], AskStatus>('ask-status');
const askListResource = defineSdkResource<
  [pages: number],
  { items: AskConversations['items']; more: boolean }
>('ask-conversations');
const askConversationResource = defineSdkResource<
  [conversationId: string],
  AskConversation | null
>('ask-conversation');

const askCurrentResource = defineSdkResource<[attempt: number], AskCurrent>(
  'ask-current',
);

/** Reads a person's conversations again after one changed. */
export function refreshAskConversations(scopeKey: string): Promise<void>[] {
  return [
    askListResource.invalidateAll(scopeKey),
    askConversationResource.invalidateAll(scopeKey),
  ];
}

export function refreshAskList(scopeKey: string): Promise<void> {
  return askListResource.invalidateAll(scopeKey);
}

export function refreshAskConversation(
  scopeKey: string,
  conversationId: string,
): Promise<void> {
  return askConversationResource.invalidate(scopeKey, [conversationId]);
}

export function refreshAskStatus(scopeKey: string): Promise<void> {
  return askStatusResource.invalidateAll(scopeKey);
}

/** Whether this person may ask. The shell reads it to offer Ask or not. */
export function useAskStatus(): QueryResult<AskStatus> {
  const { client, scopeKey } = useScopedSdk();
  return askStatusResource.use(scopeKey, [], async (signal) =>
    unwrap(await client.GET('/api/v1/me/ask', { signal })),
  );
}

/** How one thing an answer may offer is said and done, as the server lists it. */
export function useAskAction(kind: AskStatus['actions'][number]['kind']) {
  return useAskStatus().data?.actions.find((action) => action.kind === kind);
}

export function useAskConversations(pages: number) {
  const { client, scopeKey } = useScopedSdk();
  return askListResource.use(
    scopeKey,
    [pages],
    async (signal) => {
      const found = await iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/me/ask/conversations', {
              signal,
              params: { query: { limit: 30, ...(cursor ? { cursor } : {}) } },
            }),
          ),
        { maxPages: pages, signal },
      );
      return { items: found.items, more: !found.complete };
    },
    { retainOnTransientError: true },
  );
}

/** One conversation; an empty id reads nothing. */
export function useAskConversation(conversationId: string) {
  const { client, scopeKey } = useScopedSdk();
  return askConversationResource.use(
    scopeKey,
    [conversationId],
    async (signal) =>
      conversationId
        ? unwrap(
            await client.GET('/api/v1/me/ask/conversations/{conversationId}', {
              signal,
              params: { path: { conversationId } },
            }),
          )
        : null,
    { retainOnTransientError: true },
  );
}

/**
 * The question being answered now. Each attempt reads its own, so what was
 * known about an earlier question is never taken for this one.
 */
export function useAskCurrent(attempt: number) {
  const { client, scopeKey } = useScopedSdk();
  return askCurrentResource.use(
    scopeKey,
    [attempt],
    async (signal) =>
      attempt
        ? unwrap(await client.GET('/api/v1/me/ask/current', { signal }))
        : { turn: null },
    { retainOnTransientError: true },
  );
}
