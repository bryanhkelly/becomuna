import { DirectoryTable, EmptyState, Panel } from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { DrawerAction } from './drawer-action.js';
import { formText, OperationForm } from './operation-form.js';

/** A site can share its organization's name, so a site always says it is one. */
const siteLabel = (name: string) => `Site: ${name}`;

/** Urgent alerts an administrator sends to a site or the whole organization. */
export function OrganizationAlerts({
  organizationId,
}: {
  organizationId: string;
}) {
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
    .map((site) => ({ value: site.id, label: siteLabel(site.name) }));

  return (
    <Panel
      title="Urgent alerts"
      description="For closures and emergencies. Everyone at the site or organization is told at once."
      actions={
        <DrawerAction
          label="New urgent alert"
          title="New urgent alert"
          description="It is sent as soon as you choose Send alert, and cannot be taken back."
        >
          <OperationForm
            compact
            submitLabel="Send alert"
            successLabel="Alert sent."
            renderResult={(alert: { alertId: string }) => (
              <Link to={recordPath({ kind: 'alert', alertId: alert.alertId })}>
                Open the alert
              </Link>
            )}
            refresh={[alerts.refetch]}
            fields={[
              {
                name: 'siteId',
                label: 'Who receives it',
                type: 'select',
                required: true,
                options: [
                  { value: 'all', label: 'Whole organization' },
                  ...activeSites,
                ],
              },
              { name: 'title', label: 'Title', required: true },
              {
                name: 'body',
                label: 'Message',
                type: 'textarea',
                required: true,
              },
            ]}
            onSubmit={async (values) => {
              const siteId = formText(values['siteId']);
              if (!siteId) throw new Error('Choose who receives it.');
              return unwrap(
                await client.POST(
                  '/api/v1/organizations/{organizationId}/alerts',
                  {
                    headers,
                    params: { path: { organizationId } },
                    body: {
                      ...(siteId === 'all' ? {} : { siteId }),
                      title: formText(values['title']).trim(),
                      body: formText(values['body']).trim(),
                      idempotencyKey: values.idempotencyKey,
                    },
                  },
                ),
              );
            }}
          />
        </DrawerAction>
      }
    >
      <DirectoryTable
        label="Urgent alerts"
        caption="Alerts sent by this organization"
        rows={alerts.data?.items ?? []}
        rowKey={(item) => item.alertId}
        columns={[
          {
            id: 'title',
            title: 'Alert',
            render: (item) => (
              <Link to={recordPath({ kind: 'alert', alertId: item.alertId })}>
                {item.title}
              </Link>
            ),
          },
          {
            id: 'site',
            title: 'Sent to',
            render: (item) =>
              item.siteName ? siteLabel(item.siteName) : 'Whole organization',
          },
          {
            id: 'recipients',
            title: 'People told',
            align: 'end',
            render: (item) => String(item.recipientCount),
          },
          {
            id: 'sent',
            title: 'Sent',
            render: (item) => formatDateTime(item.sentAt),
          },
          {
            id: 'author',
            title: 'Sent by',
            render: (item) => item.authorName ?? 'Not recorded',
          },
        ]}
        state={queryView(alerts, 'Loading alerts.')}
        onRetry={() => void alerts.refetch()}
        empty={<EmptyState title="No alerts sent" kind="records" />}
      />
    </Panel>
  );
}
