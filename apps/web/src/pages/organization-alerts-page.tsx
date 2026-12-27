import { OrganizationAlertPage as OrganizationAlertView } from '@becomuna/brentwood/pages';
import { useParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/** One alert, for its recipients and the organization's administrators. */
export function OrganizationAlertPage() {
  const { alertId = '' } = useParams();
  const { scopeKey } = useSession();
  return <OrganizationAlert key={`${scopeKey}:${alertId}`} alertId={alertId} />;
}

function OrganizationAlert({ alertId }: { alertId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const alert = useSdkQuery(`${scopeKey}:alert:${alertId}`, async (signal) =>
    unwrap(
      await client.GET('/api/v1/alerts/{alertId}', {
        headers,
        signal,
        params: { path: { alertId } },
      }),
    ),
  );
  return (
    <OrganizationAlertView
      frameId="main-content"
      notificationsHref="/notifications"
      alert={queryView(alert, 'Loading alert.')}
      {...(alert.data
        ? {
            details: {
              organizationName: alert.data.organizationName,
              title: alert.data.title,
              siteName: alert.data.siteName,
              sentAt: formatDateTime(alert.data.sentAt),
              body: alert.data.body,
            },
          }
        : {})}
      onRetry={() => void alert.refetch()}
    />
  );
}
