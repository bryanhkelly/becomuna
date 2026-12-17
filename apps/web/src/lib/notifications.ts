import { hasWorkspaceExperience } from '@becomuna/sdk';
import { useEffect, useMemo, useState } from 'react';
import { unwrap } from './api.js';
import {
  presentNotification,
  type NotificationAudience,
} from './notification-presentation.js';
import { invalidateSdkQuery, useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

export type NotificationFilter = 'all' | 'unread';

function feedKey(
  scopeKey: string,
  filter: NotificationFilter,
  limit: number,
  cursor = '',
) {
  return `${scopeKey}:notifications:${filter}:${cursor || 'first'}:${limit}`;
}

function summaryKey(scopeKey: string) {
  return `${scopeKey}:notifications:summary`;
}

/** First pages mounted by the shell link and the notifications page. */
const mountedFirstPages: readonly [NotificationFilter, number][] = [
  ['all', 50],
  ['unread', 50],
  ['all', 8],
];

/** Audience flags derived from presentation eligibility, not authorization. */
export function useNotificationAudience(): NotificationAudience {
  const { session } = useScopedSdk();
  return { family: hasWorkspaceExperience(session?.workspace, 'family') };
}

/**
 * One page of the personal feed, newest first. The API orders by creation
 * time and filters unread on the server, so pages are already authoritative.
 */
export function useNotificationFeed(
  options: {
    limit?: number;
    cursor?: string;
    filter?: NotificationFilter;
  } = {},
) {
  const { client, organizationHeaders, scopeKey } = useScopedSdk();
  const audience = useNotificationAudience();
  const { limit = 50, cursor, filter = 'all' } = options;
  const query = useSdkQuery(
    feedKey(scopeKey, filter, limit, cursor),
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/notifications', {
          headers: organizationHeaders,
          signal,
          params: {
            query: {
              limit,
              ...(cursor ? { cursor } : {}),
              ...(filter === 'unread' ? { state: 'unread' as const } : {}),
            },
          },
        }),
      ),
  );
  const items = useMemo(
    () =>
      (query.data?.items ?? []).map((item) =>
        presentNotification(item, audience),
      ),
    [query.data, audience.family],
  );
  return { ...query, items, nextCursor: query.data?.nextCursor ?? null };
}

/** How often a visible shell rereads the unread count. */
const unreadRefreshMs = 120_000;

/**
 * The actor's authoritative unread count. Every consumer shares one cached
 * read; the one consumer that passes `live` (the shell notification link)
 * rereads it when the page becomes visible again and periodically while it is
 * visible, so notifications created elsewhere reach the badge.
 */
export function useUnreadNotificationCount(options: { live?: boolean } = {}) {
  const { client, organizationHeaders, scopeKey } = useScopedSdk();
  const query = useSdkQuery(summaryKey(scopeKey), async (signal) =>
    unwrap(
      await client.GET('/api/v1/me/notifications/summary', {
        headers: organizationHeaders,
        signal,
      }),
    ),
  );
  const { refetch } = query;
  const live = options.live === true;
  useEffect(() => {
    if (!live) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') void refetch();
    };
    const timer = window.setInterval(refresh, unreadRefreshMs);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [live, refetch]);
  return { ...query, unread: query.data?.unread };
}

/** Marks a notification read and refreshes the mounted first pages. */
export function useMarkNotificationRead() {
  const { client, organizationHeaders, scopeKey } = useScopedSdk();
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState<string>();

  async function markRead(notificationId: string, refresh?: () => unknown) {
    if (pending) return;
    setPending(notificationId);
    setError(undefined);
    try {
      unwrap(
        await client.POST('/api/v1/me/notifications/{notificationId}/read', {
          headers: organizationHeaders,
          params: { path: { notificationId } },
        }),
      );
      await Promise.all([
        ...mountedFirstPages.map(([filter, limit]) =>
          invalidateSdkQuery(feedKey(scopeKey, filter, limit)),
        ),
        invalidateSdkQuery(summaryKey(scopeKey)),
        refresh?.(),
      ]);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Read state was not updated.',
      );
    } finally {
      setPending(undefined);
    }
  }

  return { markRead, pending, error };
}
