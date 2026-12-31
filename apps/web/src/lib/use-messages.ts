import { iterateCollection } from '@becomuna/sdk';
import { mergeAnnouncements } from './messages.js';
import { useVisibleRefresh } from './use-visible-refresh.js';
import { unwrap } from './api.js';
import { useSdkQuery, type QueryResult } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** Reads again while the page is in view, so new messages appear by themselves. */
export function useMessagePolling(
  query: Pick<QueryResult<unknown>, 'loading' | 'refetch'>,
  enabled = true,
) {
  useVisibleRefresh(enabled && !query.loading, query.refetch, 30_000);
}

export function useMessageInbox() {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:internal-inbox:all`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/me/communication-threads', {
              headers,
              signal,
              params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
            }),
          ),
        { signal },
      ),
    { retainOnTransientError: true },
  );
}

export function useMessageClasses() {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:message-classes`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/message-classes', { headers, signal }),
      ).items,
  );
}

export function useMessageAnnouncements() {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(`${scopeKey}:message-announcements`, async (signal) => {
    const query = (cursor: string | null) => ({
      headers,
      signal,
      params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
    });
    const [classes, organizations] = await Promise.all([
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/me/class-announcements', query(cursor)),
          ),
        { signal },
      ),
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/me/organization-announcements',
              query(cursor),
            ),
          ),
        { signal },
      ),
    ]);
    return {
      items: mergeAnnouncements(classes.items, organizations.items),
      complete: classes.complete && organizations.complete,
    };
  });
}

export function useThreadMessages(threadId: string | undefined) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:communication-history:${threadId ?? 'none'}`,
    async (signal) =>
      threadId
        ? iterateCollection(
            async (cursor) =>
              unwrap(
                await client.GET(
                  '/api/v1/me/communication-threads/{threadId}/messages',
                  {
                    headers,
                    signal,
                    params: {
                      path: { threadId },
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

/** The files of a private conversation, and whether it takes new ones. */
export function useMessageFiles(threadId: string | undefined) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:message-files:${threadId ?? 'none'}`,
    async (signal) =>
      threadId
        ? unwrap(
            await client.GET(
              '/api/v1/me/communication-threads/{threadId}/files',
              { headers, signal, params: { path: { threadId } } },
            ),
          )
        : undefined,
    { retainOnTransientError: true },
  );
}

/** People the reader may write to in each class, read once for the whole page. */
export function useClassPeople(classIds: readonly string[], enabled: boolean) {
  const { client, headers, scopeKey } = useScopedSdk();
  const ids = enabled ? [...classIds].sort() : [];
  return useSdkQuery(
    `${scopeKey}:message-class-people:${ids.join(',')}`,
    async (signal) =>
      new Map(
        await Promise.all(
          ids.map(async (classId) => {
            const people = await iterateCollection(
              async (cursor) =>
                unwrap(
                  await client.GET(
                    '/api/v1/classes/{classId}/message-contacts',
                    {
                      headers,
                      signal,
                      params: {
                        path: { classId },
                        query: { limit: 50, ...(cursor ? { cursor } : {}) },
                      },
                    },
                  ),
                ),
              { signal },
            );
            return [classId, people.items] as const;
          }),
        ),
      ),
  );
}

/** Whether a private conversation is blocked, and who may block it. */
export function usePrivateContext(threadId: string | undefined) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:private-thread:${threadId ?? 'none'}`,
    async (signal) =>
      threadId
        ? unwrap(
            await client.GET(
              '/api/v1/me/communication-threads/{threadId}/private-context',
              { headers, signal, params: { path: { threadId } } },
            ),
          )
        : null,
  );
}

/** The current state of a class's discussions, for those who can lock them. */
export function useDiscussionStates(classId: string | undefined) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:discussion-heads:${classId ?? 'none'}`,
    async (signal) =>
      classId
        ? (
            await iterateCollection(
              async (cursor) =>
                unwrap(
                  await client.GET('/api/v1/classes/{classId}/discussions', {
                    headers,
                    signal,
                    params: {
                      path: { classId },
                      query: { limit: 50, ...(cursor ? { cursor } : {}) },
                    },
                  }),
                ),
              { signal },
            )
          ).items
        : [],
  );
}

/** The safeguarding team's alerts. Undefined for everyone outside the team. */
export function useTeamAlerts() {
  const { client, headers, operationId, scopeKey, session } = useScopedSdk();
  const team =
    session?.context.grantKind === 'self' &&
    session.context.representedPersonId === session.actor.personId &&
    session.workspace.capabilities.includes('write_safeguarding') &&
    !session.workspace.siteScoped
      ? operationId
      : undefined;
  const alerts = useSdkQuery(
    `${scopeKey}:safety-alerts:${team ?? 'none'}`,
    async (signal) =>
      team
        ? (
            await iterateCollection(
              async (cursor) =>
                unwrap(
                  await client.GET('/api/v1/safety-alerts', {
                    headers,
                    signal,
                    params: {
                      query: {
                        limit: 50,
                        operationId: team,
                        ...(cursor ? { cursor } : {}),
                      },
                    },
                  }),
                ),
              { signal },
            )
          ).items
        : [],
  );
  return { team, alerts };
}

export function useAlertMessages(reportId: string | undefined) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:safety-alert:${reportId ?? 'none'}`,
    async (signal) =>
      reportId
        ? unwrap(
            await client.GET('/api/v1/safety-alerts/{reportId}/messages', {
              headers,
              signal,
              params: { path: { reportId } },
            }),
          )
        : null,
  );
}
