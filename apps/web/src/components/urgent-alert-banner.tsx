import { AnnouncementBanner, Button } from '@becomuna/brentwood';
import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import {
  useNotificationActions,
  useUnreadUrgentAlert,
} from '../lib/notifications.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/**
 * The newest unread urgent alert, on every page until the person opens or
 * dismisses it. Both mark it read; it stays in the notifications list.
 */
export function UrgentAlertBanner() {
  const alert = useUnreadUrgentAlert();
  return alert ? <UnreadAlert key={alert.notificationId} {...alert} /> : null;
}

function UnreadAlert({
  notificationId,
  alertId,
}: {
  notificationId: string;
  alertId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const { pathname } = useLocation();
  const actions = useNotificationActions();
  const href = recordPath({ kind: 'alert', alertId });
  const opened = pathname === href;
  const alert = useSdkQuery(`${scopeKey}:alert:${alertId}`, async (signal) =>
    unwrap(
      await client.GET('/api/v1/alerts/{alertId}', {
        headers,
        signal,
        params: { path: { alertId } },
      }),
    ),
  );
  // Read only once the alert's own page has its text to show.
  const read = opened && Boolean(alert.data);
  const marked = useRef(false);
  useEffect(() => {
    if (!read || marked.current) return;
    marked.current = true;
    void actions.setStatus(notificationId, 'read');
  }, [read, notificationId, actions]);

  // The alert page shows the alert itself. Elsewhere, wait for the title
  // rather than announce a placeholder first; a failed read still warns.
  if (opened || (!alert.data && !alert.error)) return null;
  return (
    <AnnouncementBanner
      tone="danger"
      title={alert.data?.title ?? 'Urgent notice'}
      action={
        <Button asChild variant="outline" size="sm">
          <Link to={href}>Open alert</Link>
        </Button>
      }
      onDismiss={() => void actions.setStatus(notificationId, 'read')}
    >
      {alert.data
        ? `From ${alert.data.siteName ?? alert.data.organizationName}`
        : 'Open this urgent notice now.'}
      {actions.error ? <p>{actions.error}</p> : null}
    </AnnouncementBanner>
  );
}
