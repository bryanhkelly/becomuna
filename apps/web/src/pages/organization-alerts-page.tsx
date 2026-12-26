import {
  OrganizationAlertPage as OrganizationAlertView,
  OrganizationAlertsPage as OrganizationAlertsView,
  type OrganizationAlertDraft,
} from '@becomuna/brentwood/pages';
import { useParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import type { OperationField } from '../lib/operation-draft.js';
import { usePageDraft } from '../lib/page-draft.js';
import { commandState, queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { recordPath } from '../lib/record-routes.js';

const emptyDraft: OrganizationAlertDraft = { siteId: '', title: '', body: '' };

/** Urgent school-family alerts an organization administrator sends to a
 * site or the whole organization. */
export function OrganizationAlertsPage() {
  const { organizationId = '' } = useParams();
  const { scopeKey } = useSession();
  return (
    <OrganizationAlerts
      key={`${scopeKey}:${organizationId}`}
      organizationId={organizationId}
    />
  );
}

function OrganizationAlerts({ organizationId }: { organizationId: string }) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const alerts = useSdkQuery(
    `${scopeKey}:organization-alerts:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/organizations/{organizationId}/alerts', {
          headers,
          signal,
          params: { path: { organizationId } },
        }),
      ),
  );
  const sites = useSdkQuery(
    `${scopeKey}:organization-alerts:${organizationId}:sites`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/organizations/{organizationId}/sites', {
          headers,
          signal,
          params: { path: { organizationId }, query: { limit: 99 } },
        }),
      ),
  );
  const activeSites = (sites.data?.items ?? [])
    .filter((site) => site.status === 'active')
    .map((site) => ({ id: site.id, name: site.name }));
  const fields: readonly OperationField[] = [
    {
      name: 'siteId',
      label: 'Who receives it',
      type: 'select',
      options: [
        { value: '', label: 'Whole organization' },
        ...activeSites.map((site) => ({ value: site.id, label: site.name })),
      ],
    },
    { name: 'title', label: 'Title', required: true },
    { name: 'body', label: 'Message', type: 'textarea', required: true },
  ];
  const sending = useSdkMutation<{ alertId: string }>();
  const draft = usePageDraft(emptyDraft, fields, sending);

  return (
    <OrganizationAlertsView
      frameId="main-content"
      organizationHref={recordPath({
        kind: 'organization',
        organizationId: organizationId,
      })}
      alerts={queryView(alerts, 'Loading alerts.')}
      items={(alerts.data?.items ?? []).map((item) => ({
        id: item.alertId,
        title: item.title,
        href: recordPath({ kind: 'alert', alertId: item.alertId }),
        sentAt: formatDateTime(item.sentAt),
        siteName: item.siteName,
        recipientCount: item.recipientCount,
        ...(item.authorName ? { authorName: item.authorName } : {}),
      }))}
      onRetry={() => void alerts.refetch()}
      sites={activeSites}
      draft={draft.values}
      onDraftChange={(next) => {
        if (sending.pending) return;
        draft.update(next);
        sending.reset();
      }}
      dirty={draft.dirty}
      errors={draft.errors}
      send={commandState(sending, 'Alert sent.')}
      onSend={() => {
        if (sending.pending || !draft.validate()) return;
        const values = draft.values;
        void sending.execute(
          async (idempotencyKey) =>
            unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/alerts',
                {
                  headers,
                  params: { path: { organizationId } },
                  body: {
                    ...(values.siteId ? { siteId: values.siteId } : {}),
                    title: values.title.trim(),
                    body: values.body.trim(),
                    idempotencyKey,
                  },
                },
              ),
            ),
          { refresh: [alerts.refetch] },
        );
      }}
      {...(sending.accepted && sending.result
        ? {
            sentAlertHref: recordPath({
              kind: 'alert',
              alertId: sending.result.alertId,
            }),
          }
        : {})}
    />
  );
}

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
