import {
  Button,
  DirectoryTable,
  EmptyState,
  WorkspaceNotice,
  WorkspacePanel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type Notification = {
  id: string;
  kind: string;
  state: 'unread' | 'read' | 'archived';
  payload: Record<string, unknown>;
  createdAt: string;
};

export function NotificationsPanel() {
  const { scopeKey } = useSession();
  return <ScopedNotificationsPanel key={scopeKey} />;
}

function ScopedNotificationsPanel() {
  const { context } = useApiContext();
  const { organizationHeaders, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState<string>();
  const [cursor, setCursor] = useState<string>();
  const notifications = useSdkQuery(
    `${scopeKey}:notifications:${cursor || 'first'}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/notifications', {
          headers: organizationHeaders,
          signal,
          params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
        }),
      ),
  );

  async function markRead(notificationId: string) {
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
      await notifications.refetch();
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

  const columns: DirectoryColumn<Notification>[] = [
    { id: 'kind', title: 'Kind', render: (item) => item.kind },
    {
      id: 'created',
      title: 'Created',
      render: (item) => new Date(item.createdAt).toLocaleString(),
    },
    { id: 'state', title: 'Read state', render: (item) => item.state },
    {
      id: 'action',
      title: 'Action',
      render: (item) => (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={item.state !== 'unread' || Boolean(pending)}
          loading={pending === item.id}
          onClick={() => void markRead(item.id)}
        >
          Mark read
        </Button>
      ),
    },
  ];

  return (
    <WorkspacePanel
      title="Notifications"
      description="Authorized notification receipts for the current actor. Read state is not proof of external delivery."
    >
      {error ? (
        <WorkspaceNotice tone="danger" announcement="assertive">
          {error}
        </WorkspaceNotice>
      ) : null}
      <DirectoryTable
        label="Notifications"
        caption="Canonical notification entries"
        rows={notifications.data?.items || []}
        columns={columns}
        rowKey={(item) => item.id}
        loading={notifications.loading ? 'Loading notifications.' : false}
        {...(notifications.error instanceof Error
          ? { error: notifications.error.message }
          : {})}
        onRetry={() => void notifications.refetch()}
        empty={<EmptyState title="No notifications" kind="records" />}
      />
      <div className="action-row">
        <Button
          type="button"
          variant="outline"
          disabled={!cursor || notifications.loading || Boolean(pending)}
          onClick={() => setCursor(undefined)}
        >
          First page
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={
            !notifications.data?.nextCursor ||
            notifications.loading ||
            Boolean(pending)
          }
          onClick={() => setCursor(notifications.data?.nextCursor || undefined)}
        >
          Next page
        </Button>
      </div>
    </WorkspacePanel>
  );
}
