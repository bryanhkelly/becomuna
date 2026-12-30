import { NotificationsPage as NotificationsView } from '@becomuna/brentwood/pages';
import { useState } from 'react';
import {
  canChangeNotificationStatus,
  notificationManageActions,
  useMinuteClock,
  useNotificationActions,
  useNotificationFeed,
  type NotificationFilter,
} from '../lib/notifications.js';
import { queryView } from '../lib/page-state.js';
import { useSession } from '../lib/session.js';
import { useUrlChoice } from '../lib/url-state.js';

const notificationFilters: readonly NotificationFilter[] = ['all', 'unread'];

export function NotificationsPage() {
  const { scopeKey } = useSession();
  return <ScopedNotifications key={scopeKey} />;
}

function ScopedNotifications() {
  const [filter, setFilter] = useUrlChoice<NotificationFilter>(
    'notifications',
    notificationFilters,
    'all',
  );
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors[cursors.length - 1];
  const feed = useNotificationFeed({ filter, ...(cursor ? { cursor } : {}) });
  const snoozed = useNotificationFeed({ filter: 'snoozed' });
  const read = useNotificationActions();
  const now = useMinuteClock();
  const busy = feed.loading || Boolean(read.pending);
  const view = queryView(feed, 'Loading notifications.');
  return (
    <NotificationsView
      frameId="main-content"
      subtitle={null}
      feedPanel={{ title: 'Notifications' }}
      // A failed refresh keeps the notifications already on screen.
      state={
        view.kind === 'ready' && feed.error instanceof Error
          ? {
              kind: 'ready',
              retained: { kind: 'error', detail: feed.error.message },
            }
          : view
      }
      onRetry={() => void feed.refetch()}
      command={
        read.error
          ? { kind: 'failed', detail: read.error }
          : { kind: read.pending ? 'pending' : 'idle' }
      }
      feed={{
        items: feed.items,
        filter,
        onFilterChange: (next) => {
          setFilter(next);
          setCursors([]);
        },
        busy,
        now,
        snoozedItems: snoozed.items,
        manageActions: notificationManageActions,
        onManage: (item, action) =>
          void read.manage(item, action, feed.refetch),
        canChangeStatus: canChangeNotificationStatus,
        onStatusChange: (id, status) =>
          void read.setStatus(id, status, feed.refetch),
        onReadAll: () =>
          // Through the newest notification on screen, so one that arrives
          // afterwards stays unread. Past the first page the newest is not
          // loaded, and the person asked for everything.
          void read.readAll(
            cursor ? undefined : feed.items[0]?.id,
            feed.refetch,
          ),
      }}
      paging={{
        hasEarlierPages: Boolean(cursor),
        hasNextPage: Boolean(feed.nextCursor),
        busy,
        onFirstPage: () => setCursors([]),
        onNextPage: () => {
          if (feed.nextCursor) setCursors([...cursors, feed.nextCursor]);
        },
      }}
    />
  );
}
