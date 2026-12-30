import {
  ProductNotificationLink,
  type NotificationItem,
} from '@becomuna/brentwood';
import {
  canChangeNotificationStatus,
  notificationManageActions,
  useLiveNotifications,
  useMinuteClock,
  useNotificationActions,
  useNotificationFeed,
  useUnreadNotificationCount,
} from '../lib/notifications.js';

const recentLimit = 8;

/**
 * Shell notification link with recent entries and the authoritative unread
 * count from the summary endpoint, never a count of one loaded page.
 */
export function NotificationLink() {
  const recent = useNotificationFeed({ limit: recentLimit, live: true });
  const unread = useUnreadNotificationCount();
  const actions = useNotificationActions();
  const now = useMinuteClock();
  useLiveNotifications();
  return (
    <ProductNotificationLink
      href="/notifications"
      label="Notifications"
      preferencesHref="/me/settings/notifications"
      {...(unread.unread !== undefined ? { unread: unread.unread } : {})}
      feed={{
        items: recent.items,
        // A background reread keeps the list usable.
        busy: (recent.loading && !recent.data) || Boolean(actions.pending),
        compact: true,
        now,
        manageActions: notificationManageActions,
        onManage: (item, action) => void actions.manage(item, action),
        limit: recentLimit,
        canChangeStatus: canChangeNotificationStatus,
        onStatusChange: (id: string, status: NotificationItem['status']) =>
          void actions.setStatus(id, status),
        onReadAll: () => void actions.readAll(recent.items[0]?.id),
      }}
    />
  );
}
