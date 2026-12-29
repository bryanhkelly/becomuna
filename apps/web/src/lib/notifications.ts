import type { NotificationItem } from '@becomuna/brentwood';
import { classifyNotification, hasWorkspaceExperience } from '@becomuna/sdk';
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

/** How often a visible shell rereads its notifications. */
const liveRefreshMs = 120_000;

/**
 * Rereads when the page becomes visible or focused again and periodically
 * while it is visible, so notifications created elsewhere reach the shell.
 */
function useLiveRefresh(live: boolean, refetch: () => Promise<void>) {
  useEffect(() => {
    if (!live) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') void refetch();
    };
    const timer = window.setInterval(refresh, liveRefreshMs);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [live, refetch]);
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
    /** Reread while the shell is open, keeping the list if a reread fails. */
    live?: boolean;
  } = {},
) {
  const { client, organizationHeaders, scopeKey } = useScopedSdk();
  const audience = useNotificationAudience();
  const { limit = 50, cursor, filter = 'all', live = false } = options;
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
    { retainOnTransientError: live },
  );
  useLiveRefresh(live, query.refetch);
  const items = useMemo(
    () =>
      (query.data?.items ?? []).map((item) =>
        presentNotification(item, audience),
      ),
    [query.data, audience.family],
  );
  return { ...query, items, nextCursor: query.data?.nextCursor ?? null };
}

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
  useLiveRefresh(options.live === true, query.refetch);
  return { ...query, unread: query.data?.unread };
}

/**
 * The person's newest unread urgent alert, for the banner on every page. It
 * shares the unread feed's first page with the notifications page, so reading
 * the alert anywhere clears the banner.
 */
export function useUnreadUrgentAlert() {
  const feed = useNotificationFeed({ filter: 'unread', live: true });
  for (const item of feed.data?.items ?? []) {
    const subject = classifyNotification(item);
    if (subject?.type === 'organization_alert' && item.state === 'unread')
      return { notificationId: item.id, alertId: subject.alertId };
  }
  return undefined;
}

/** Marks a notification read and refreshes the mounted first pages. */
/** The persisted state the API stores for each feed status. */
const storedStatus = {
  read: 'read',
  unread: 'unread',
  dismissed: 'dismiss',
} as const satisfies Record<NotificationItem['status'], string>;

/**
 * Feed actions: one notification read, unread or dismissed, or everything
 * read up to the newest notification the person has seen. Dismissal is final.
 * Each action refreshes the mounted first pages and the unread count.
 */
export function useNotificationActions() {
  const { client, organizationHeaders, scopeKey } = useScopedSdk();
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState<string>();

  async function run(key: string, action: () => Promise<unknown>) {
    if (pending) return;
    setPending(key);
    setError(undefined);
    try {
      await action();
      await Promise.all([
        ...mountedFirstPages.map(([filter, limit]) =>
          invalidateSdkQuery(feedKey(scopeKey, filter, limit)),
        ),
        invalidateSdkQuery(summaryKey(scopeKey)),
      ]);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'The notification was not updated.',
      );
    } finally {
      setPending(undefined);
    }
  }

  function setStatus(
    notificationId: string,
    status: NotificationItem['status'],
    refresh?: () => unknown,
  ) {
    const params = { path: { notificationId } };
    const headers = organizationHeaders;
    return run(notificationId, async () => {
      const stored = storedStatus[status];
      unwrap(
        stored === 'read'
          ? await client.POST(
              '/api/v1/me/notifications/{notificationId}/read',
              {
                headers,
                params,
              },
            )
          : stored === 'unread'
            ? await client.POST(
                '/api/v1/me/notifications/{notificationId}/unread',
                { headers, params },
              )
            : await client.POST(
                '/api/v1/me/notifications/{notificationId}/dismiss',
                { headers, params },
              ),
      );
      await refresh?.();
    });
  }

  /** Marks read through `through`, the newest notification on screen. */
  function readAll(through: string | undefined, refresh?: () => unknown) {
    return run('all', async () => {
      unwrap(
        await client.POST('/api/v1/me/notifications/read-all', {
          headers: organizationHeaders,
          body: through ? { through } : {},
        }),
      );
      await refresh?.();
    });
  }

  return { setStatus, readAll, pending, error };
}

/** Which feed status changes a person can make. Dismissal is final. */
export function canChangeNotificationStatus(
  item: NotificationItem,
  next: NotificationItem['status'],
): boolean {
  if (item.status === 'dismissed') return false;
  if (next === 'dismissed') return true;
  return item.status !== next;
}
