import type { NotificationItem } from '@becomuna/brentwood';
import { classifyNotification, hasWorkspaceExperience } from '@becomuna/sdk';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { unwrap } from './api.js';
import {
  presentNotification,
  type NotificationAudience,
  type MuteSubject,
  type OpensHere,
} from './notification-presentation.js';
import { invalidateSdkQuery, useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import { useVisibleRefresh } from './use-visible-refresh.js';
import { snoozeUntil, type ManagementAction } from './notification-snooze.js';
import { workspaceStep } from './notification-workspace.js';

export type NotificationFilter = 'all' | 'unread';
/** Snoozed notifications are in no other list until they come back. */
type NotificationView = NotificationFilter | 'snoozed';

function feedKey(
  scopeKey: string,
  filter: NotificationView,
  limit: number,
  cursor = '',
) {
  return `${scopeKey}:notifications:${filter}:${cursor || 'first'}:${limit}`;
}

function summaryKey(scopeKey: string) {
  return `${scopeKey}:notifications:summary`;
}

/** First pages mounted by the shell link and the notifications page. */
const mountedFirstPages: readonly [NotificationView, number][] = [
  ['all', 50],
  ['snoozed', 50],
  ['unread', 50],
  ['all', 8],
];

async function refreshLists(scopeKey: string) {
  await Promise.all(
    mountedFirstPages.map(([filter, limit]) =>
      invalidateSdkQuery(feedKey(scopeKey, filter, limit)),
    ),
  );
}

/** Audience flags derived from presentation eligibility, not authorization. */
export function useNotificationAudience(): NotificationAudience {
  const { session } = useScopedSdk();
  return { family: hasWorkspaceExperience(session?.workspace, 'family') };
}

/** How often a visible shell checks for something new. */
const liveRefreshMs = 15_000;

/** Whether a page opens in the workspace that is selected now. */
function useOpensHere(): OpensHere {
  const { session, contexts, operations, operationId } = useScopedSdk();
  return useCallback(
    (wanted) =>
      workspaceStep(wanted, { session, contexts, operations, operationId })
        .kind === 'ready',
    [session, contexts, operations, operationId],
  );
}

/**
 * One page of the personal feed, newest first. The API orders by creation
 * time and filters unread on the server, so pages are already authoritative.
 */
export function useNotificationFeed(
  options: {
    limit?: number;
    cursor?: string;
    filter?: NotificationView;
    /** Keep the list on screen if a reread fails. */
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
              ...(filter === 'all' ? {} : { state: filter }),
            },
          },
        }),
      ),
    { retainOnTransientError: live },
  );
  const opensHere = useOpensHere();
  const items = useMemo(
    () =>
      (query.data?.items ?? []).map((item) =>
        presentNotification(item, audience, opensHere),
      ),
    [query.data, audience.family, opensHere],
  );
  return { ...query, items, nextCursor: query.data?.nextCursor ?? null };
}

/** The actor's authoritative unread count, one cached read for every reader. */
export function useUnreadNotificationCount() {
  const { client, organizationHeaders, scopeKey } = useScopedSdk();
  const query = useSdkQuery(summaryKey(scopeKey), async (signal) =>
    unwrap(
      await client.GET('/api/v1/me/notifications/summary', {
        headers: organizationHeaders,
        signal,
      }),
    ),
  );
  return { ...query, unread: query.data?.unread };
}

/**
 * Keeps the bell, the urgent banner and an open notifications page current.
 * The shell mounts it once. While the page is visible it rereads the count,
 * which is one small query, and the lists only when the count changed: every
 * few seconds, when the person returns to the page, and at once when a push
 * reaches this browser.
 */
export function useLiveNotifications() {
  const { scopeKey } = useScopedSdk();
  const { unread, refetch } = useUnreadNotificationCount();
  const seen = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (unread === undefined) return;
    const changed = seen.current !== undefined && seen.current !== unread;
    seen.current = unread;
    if (changed) void refreshLists(scopeKey);
  }, [unread, scopeKey]);
  useVisibleRefresh(true, refetch, liveRefreshMs);
  useEffect(() => {
    const worker = navigator.serviceWorker as
      ServiceWorkerContainer | undefined;
    if (!worker) return;
    const arrived = (event: MessageEvent<unknown>) => {
      const message = event.data as { type?: unknown } | null;
      if (message?.type !== 'becomuna.notification') return;
      void refetch();
      void refreshLists(scopeKey);
    };
    worker.addEventListener('message', arrived);
    return () => worker.removeEventListener('message', arrived);
  }, [refetch, scopeKey]);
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
        refreshLists(scopeKey),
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

  /** Snoozes a notification or its return, or mutes what it is from. */
  function manage(
    item: NotificationItem,
    action: ManagementAction,
    refresh?: () => unknown,
  ) {
    if (action === 'mute' || action === 'unmute') {
      const [kind, subjectId] = item.topic?.split(':') ?? [];
      if ((kind !== 'conversation' && kind !== 'class') || !subjectId)
        return Promise.resolve();
      return setMute({ kind, subjectId }, action === 'mute', refresh);
    }
    const until = snoozeUntil(action, new Date());
    if (until === undefined) return Promise.resolve();
    return run(item.id, async () => {
      unwrap(
        await client.POST('/api/v1/me/notifications/{notificationId}/snooze', {
          headers: organizationHeaders,
          params: { path: { notificationId: item.id } },
          body: { until: until?.toISOString() ?? null },
        }),
      );
      await refresh?.();
    });
  }

  function setMute(
    subject: MuteSubject,
    muted: boolean,
    refresh?: () => unknown,
  ) {
    const request = {
      headers: organizationHeaders,
      params: { path: subject },
    };
    return run(`${subject.kind}:${subject.subjectId}`, async () => {
      unwrap(
        muted
          ? await client.PUT(
              '/api/v1/me/notification-mutes/{kind}/{subjectId}',
              request,
            )
          : await client.DELETE(
              '/api/v1/me/notification-mutes/{kind}/{subjectId}',
              request,
            ),
      );
      await refresh?.();
    });
  }

  return { setStatus, readAll, manage, setMute, pending, error };
}

/** What a person can do with a notification besides reading it. */
export const notificationManageActions = [
  'snooze',
  'snooze-tomorrow',
  'resume',
  'mute',
  'unmute',
] as const satisfies readonly ManagementAction[];

/** A clock for relative times, moving each minute. */
export function useMinuteClock(): string {
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    const timer = window.setInterval(
      () => setNow(new Date().toISOString()),
      60_000,
    );
    return () => window.clearInterval(timer);
  }, []);
  return now;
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
