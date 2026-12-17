import {
  ProductNotificationLink,
  type NotificationItem,
} from '@becomuna/brentwood';
import {
  useMarkNotificationRead,
  useNotificationFeed,
  useUnreadNotificationCount,
} from '../lib/notifications.js';

const recentLimit = 8;

/**
 * Shell notification link with recent entries and the authoritative unread
 * count from the summary endpoint, never a count of one loaded page.
 */
export function NotificationLink() {
  const recent = useNotificationFeed({ limit: recentLimit });
  const unread = useUnreadNotificationCount({ live: true });
  const read = useMarkNotificationRead();
  return (
    <ProductNotificationLink
      href="/notifications"
      label="Notifications"
      preferencesHref="/me/settings/notifications"
      {...(unread.unread !== undefined ? { unread: unread.unread } : {})}
      feed={{
        items: recent.items,
        busy: recent.loading || Boolean(read.pending),
        compact: true,
        limit: recentLimit,
        canChangeStatus: (
          item: NotificationItem,
          next: NotificationItem['status'],
        ) => item.status === 'unread' && next === 'read',
        onStatusChange: (id, status) => {
          if (status === 'read') void read.markRead(id);
        },
      }}
    />
  );
}
