import {
  Notice,
  PageFrame,
  PageHeader,
  Panel,
  QueryState,
  RecordList,
  RecordRow,
} from '@becomuna/brentwood';
import { Link, useParams } from 'react-router-dom';
import { CollectionState } from '../components/collection-state.js';
import { OperationForm, formText } from '../components/operation-form.js';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

function audience(siteName: string | null): string {
  return siteName ? `Everyone at ${siteName}` : 'Everyone in the organization';
}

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
  const siteOptions = [
    { value: '', label: 'Whole organization' },
    ...(sites.data?.items ?? [])
      .filter((site) => site.status === 'active')
      .map((site) => ({ value: site.id, label: site.name })),
  ];

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Communications"
        title="Urgent alerts"
        subtitle="Closures, lockdowns and other notices everyone must see now."
      />
      <Link to={`/organizations/${organizationId}`}>Back to organization</Link>
      <QueryState
        loading={alerts.loading ? 'Loading alerts.' : undefined}
        error={alerts.error instanceof Error ? alerts.error.message : undefined}
        onRetry={() => void alerts.refetch()}
      >
        {alerts.data ? (
          <>
            <Panel
              title="Send an alert"
              description="An alert reaches everyone with a role in the organization or site, and their guardians. It is emailed and pushed even to people who turned off other messages, and is never held for quiet hours."
            >
              <Notice tone="attention">
                Send alerts only for urgent safety or operational notices. Use
                class announcements and campaigns for everything else.
              </Notice>
              <OperationForm
                fields={[
                  {
                    name: 'siteId',
                    label: 'Who receives it',
                    type: 'select',
                    options: siteOptions,
                    initialValue: '',
                  },
                  { name: 'title', label: 'Title', required: true },
                  {
                    name: 'body',
                    label: 'Message',
                    type: 'textarea',
                    required: true,
                  },
                ]}
                submitLabel="Send alert"
                submitTone="danger"
                successLabel="Alert sent."
                refresh={[alerts.refetch]}
                onSubmit={async (values) => {
                  const siteId = formText(values['siteId']);
                  return unwrap(
                    await client.POST(
                      '/api/v1/organizations/{organizationId}/alerts',
                      {
                        headers,
                        params: { path: { organizationId } },
                        body: {
                          ...(siteId ? { siteId } : {}),
                          title: formText(values['title']).trim(),
                          body: formText(values['body']).trim(),
                          idempotencyKey: values.idempotencyKey,
                        },
                      },
                    ),
                  );
                }}
                nextActions={(result) => [
                  {
                    href: `/alerts/${encodeURIComponent(result.alertId)}`,
                    label: 'View alert',
                  },
                ]}
              />
            </Panel>
            <Panel title="Sent alerts">
              <CollectionState
                query={{ ...alerts, data: { complete: true } }}
                itemCount={alerts.data.items.length}
                loadingLabel="Loading alerts."
                emptyLabel="No alerts sent"
                incompleteLabel="Only the 50 most recent alerts are shown."
              >
                <RecordList label="Sent alerts" presentation="plain">
                  {alerts.data.items.map((item) => (
                    <RecordRow
                      key={item.alertId}
                      title={item.title}
                      href={`/alerts/${encodeURIComponent(item.alertId)}`}
                      detail={[
                        formatDateTime(item.sentAt),
                        audience(item.siteName),
                        item.recipientCount === null
                          ? null
                          : `${item.recipientCount} recipients`,
                        item.authorName,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    />
                  ))}
                </RecordList>
              </CollectionState>
            </Panel>
          </>
        ) : null}
      </QueryState>
    </PageFrame>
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
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow={alert.data?.organizationName ?? 'Urgent alert'}
        title={alert.data?.title ?? 'Urgent alert'}
        subtitle={
          alert.data
            ? `${audience(alert.data.siteName)} · ${formatDateTime(alert.data.sentAt)}`
            : undefined
        }
      />
      <Link to="/notifications">Back to notifications</Link>
      <QueryState
        loading={alert.loading ? 'Loading alert.' : undefined}
        error={alert.error instanceof Error ? alert.error.message : undefined}
        onRetry={() => void alert.refetch()}
      >
        {alert.data ? (
          <Panel title="Message">
            <p>{alert.data.body}</p>
          </Panel>
        ) : null}
      </QueryState>
    </PageFrame>
  );
}
