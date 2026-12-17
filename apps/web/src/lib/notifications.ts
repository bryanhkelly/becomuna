import { hasWorkspaceExperience } from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { unwrap } from './api.js';
import {
  presentNotification,
  type NotificationAudience,
} from './notification-presentation.js';
import { invalidateSdkQuery, useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

export type NotificationFilter = 'all' | 'unread';

function feedKey(scopeKey: string, cursor = '') {
  return `${scopeKey}:notifications:${cursor || 'first'}`;
}

/** Audience flags derived from presentation eligibility, not authorization. */
export function useNotificationAudience(): NotificationAudience {
  const { session } = useScopedSdk();
  return { family: hasWorkspaceExperience(session?.workspace, 'family') };
}

/**
 * One page of the personal feed, presented as Brentwood items. The current
 * API pages by notification id, not time, so items are ordered newest first
 * within the page only; migration 0099 adds time ordering, which the API does not call yet.
 */
export function useNotificationFeed(
  options: { limit?: number; cursor?: string } = {},
) {
  const { client, organizationHeaders, scopeKey } = useScopedSdk();
  const audience = useNotificationAudience();
  const { limit = 50, cursor } = options;
  const query = useSdkQuery(
    `${feedKey(scopeKey, cursor)}:${limit}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/notifications', {
          headers: organizationHeaders,
          signal,
          params: {
            query: { limit, ...(cursor ? { cursor } : {}) },
          },
        }),
      ),
  );
  const items = useMemo(
    () =>
      [...(query.data?.items ?? [])]
        .sort(
          (a, b) =>
            b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
        )
        .map((item) => presentNotification(item, audience)),
    [query.data, audience.family],
  );
  return { ...query, items, nextCursor: query.data?.nextCursor ?? null };
}

/** Marks a notification read and refreshes the mounted first pages. */
export function useMarkNotificationRead(limits: readonly number[] = [50]) {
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
        ...limits.map((limit) =>
          invalidateSdkQuery(`${feedKey(scopeKey)}:${limit}`),
        ),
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
