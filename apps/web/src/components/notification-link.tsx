import {
  ProductNotificationLink,
  type NotificationItem,
} from '@becomuna/brentwood';
import {
  useMarkNotificationRead,
  useNotificationFeed,
} from '../lib/notifications.js';

const recentLimit = 8;

/**
 * Shell notification link with recent entries. The unread count waits for
 * the summary endpoint over migration 0099; a count from one page would be wrong.
 */
export function NotificationLink() {
  const recent = useNotificationFeed();
  const read = useMarkNotificationRead();
  return (
    <ProductNotificationLink
      href="/notifications"
      label="Notifications"
      preferencesHref="/me/settings/notifications"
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
          if (status === 'read') void read.markRead(id, recent.refetch);
        },
      }}
    />
  );
}
