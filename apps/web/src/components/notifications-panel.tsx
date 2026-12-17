import { Button, NotificationFeed, Notice, Panel } from '@becomuna/brentwood';
import { useState } from 'react';
import {
  canChangeNotificationStatus,
  useNotificationActions,
  useNotificationFeed,
  type NotificationFilter,
} from '../lib/notifications.js';
import { useSession } from '../lib/session.js';
import { useUrlChoice } from '../lib/url-state.js';

const notificationFilters: readonly NotificationFilter[] = ['all', 'unread'];

export function NotificationsPanel() {
  const { scopeKey } = useSession();
  return <ScopedNotificationsPanel key={scopeKey} />;
}

function ScopedNotificationsPanel() {
  const [filter, setFilter] = useUrlChoice<NotificationFilter>(
    'notifications',
    notificationFilters,
    'all',
  );
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors[cursors.length - 1];
  const feed = useNotificationFeed({ filter, ...(cursor ? { cursor } : {}) });
  const read = useNotificationActions();

  return (
    <Panel
      title="Notifications"
      description="Read state is not proof of external delivery."
    >
      {read.error ? (
        <Notice tone="danger" announcement="assertive">
          {read.error}
        </Notice>
      ) : null}
      {feed.error instanceof Error ? (
        <Notice tone="danger" announcement="assertive">
          {feed.error.message}{' '}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void feed.refetch()}
          >
            Retry
          </Button>
        </Notice>
      ) : null}
      <NotificationFeed
        items={feed.items}
        filter={filter}
        onFilterChange={(next) => {
          setFilter(next);
          setCursors([]);
        }}
        busy={feed.loading || Boolean(read.pending)}
        canChangeStatus={canChangeNotificationStatus}
        onStatusChange={(id, status) =>
          void read.setStatus(id, status, feed.refetch)
        }
        onReadAll={() =>
          // Through the newest notification on screen, so one that arrives
          // afterwards stays unread. Past the first page the newest is not
          // loaded, and the person asked for everything.
          void read.readAll(
            cursor ? undefined : feed.items[0]?.id,
            feed.refetch,
          )
        }
      />
      <div className="action-row">
        <Button
          type="button"
          variant="outline"
          disabled={!cursor || feed.loading || Boolean(read.pending)}
          onClick={() => setCursors([])}
        >
          First page
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!feed.nextCursor || feed.loading || Boolean(read.pending)}
          onClick={() =>
            feed.nextCursor && setCursors([...cursors, feed.nextCursor])
          }
        >
          Next page
        </Button>
      </div>
    </Panel>
  );
}
