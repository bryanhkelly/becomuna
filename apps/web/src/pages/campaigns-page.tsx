import {
  Button,
  DirectoryTable,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  WorkspacePanel,
  WorkspaceNotice,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { OperationForm, formText } from '../components/operation-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type Campaign = {
  id: string;
  title: string;
  state: string;
  scheduledAt: string | null;
};

export function CampaignsPage() {
  const { organizationId = '' } = useParams();
  const { scopeKey } = useSession();
  return (
    <CampaignDirectory
      key={`${scopeKey}:${organizationId}`}
      organizationId={organizationId}
    />
  );
}

function CampaignDirectory({ organizationId }: { organizationId: string }) {
  const { context } = useApiContext();
  const { scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const headers = { 'x-becomuna-organization': organizationId };
  const [cursor, setCursor] = useState<string>();
  const records = useSdkQuery(
    `${scopeKey}:campaigns:${organizationId}:${cursor || 'first'}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/organizations/{organizationId}/campaigns', {
          headers,
          signal,
          params: {
            path: { organizationId },
            query: { limit: 50, ...(cursor ? { cursor } : {}) },
          },
        }),
      ),
  );
  const columns: DirectoryColumn<Campaign>[] = [
    {
      id: 'title',
      title: 'Campaign',
      render: (item) => (
        <Link to={`/organizations/${organizationId}/campaigns/${item.id}`}>
          {item.title}
        </Link>
      ),
    },
    { id: 'state', title: 'State', render: (item) => item.state },
    {
      id: 'scheduled',
      title: 'Scheduled',
      render: (item) =>
        item.scheduledAt
          ? new Date(item.scheduledAt).toLocaleString()
          : 'Not scheduled',
    },
  ];
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Communications"
        title="Campaigns"
        subtitle="Organization-owned campaign records and message versions."
      />
      <Link to={`/organizations/${organizationId}`}>Back to organization</Link>
      <WorkspacePanel title="Campaign directory">
        <DirectoryTable
          label="Campaigns"
          caption="Authorized campaign records"
          rows={records.data?.items || []}
          columns={columns}
          rowKey={(item) => item.id}
          loading={records.loading ? 'Loading campaigns.' : false}
          {...(records.error instanceof Error
            ? { error: records.error.message }
            : {})}
          onRetry={() => void records.refetch()}
          empty={<EmptyState title="No campaigns" kind="records" />}
        />
        <div className="action-row">
          <Button
            type="button"
            variant="outline"
            disabled={!cursor || records.loading}
            onClick={() => setCursor(undefined)}
          >
            First page
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!records.data?.nextCursor || records.loading}
            onClick={() => setCursor(records.data?.nextCursor || undefined)}
          >
            Next page
          </Button>
        </div>
      </WorkspacePanel>
      {records.data && !records.error ? (
        <WorkspacePanel
          title="Create draft"
          description="Use an existing authorized sender identity. Creation does not send a message."
        >
          <OperationForm
            fields={[
              { name: 'title', label: 'Campaign title', required: true },
              { name: 'senderId', label: 'Sender identity ID', required: true },
            ]}
            submitLabel="Create draft"
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/organizations/{organizationId}/campaigns',
                  {
                    headers,
                    params: { path: { organizationId } },
                    body: {
                      id: formText(values['idempotencyKey']),
                      title: formText(values['title']).trim(),
                      senderId: formText(values['senderId']).trim(),
                    },
                  },
                ),
              )
            }
            onSuccess={() => {
              setCursor(undefined);
              void records.refetch();
            }}
          />
        </WorkspacePanel>
      ) : null}
    </PageFrame>
  );
}

export function CampaignDetailPage() {
  const { organizationId = '', campaignId = '' } = useParams();
  const { scopeKey } = useSession();
  return (
    <CampaignDetail
      key={`${scopeKey}:${organizationId}:${campaignId}`}
      organizationId={organizationId}
      campaignId={campaignId}
    />
  );
}

function CampaignDetail({
  organizationId,
  campaignId,
}: {
  organizationId: string;
  campaignId: string;
}) {
  const { context } = useApiContext();
  const { scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const headers = { 'x-becomuna-organization': organizationId };
  const params = { path: { organizationId, campaignId } };
  const key = `${scopeKey}:campaign:${organizationId}:${campaignId}`;
  const record = useSdkQuery(key, async (signal) =>
    unwrap(
      await client.GET(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}',
        { headers, params, signal },
      ),
    ),
  );
  const message = useSdkQuery(`${key}:message`, async (signal) =>
    unwrap(
      await client.GET(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/message',
        { headers, params, signal },
      ),
    ),
  );
  function refresh() {
    void record.refetch();
    void message.refetch();
  }
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Campaigns"
        title={record.data?.title || 'Campaign details'}
      />
      <Link to={`/organizations/${organizationId}/campaigns`}>
        Back to campaigns
      </Link>
      <QueryState
        loading={record.loading ? 'Loading campaign.' : undefined}
        error={record.error instanceof Error ? record.error.message : undefined}
        onRetry={() => void record.refetch()}
      >
        {record.data ? (
          <WorkspacePanel title="Campaign record">
            <p>State: {record.data.state}</p>
            <p>Sender identity: {record.data.senderId}</p>
            <p>
              Scheduled:{' '}
              {record.data.scheduledAt
                ? new Date(record.data.scheduledAt).toLocaleString()
                : 'Not scheduled'}
            </p>
          </WorkspacePanel>
        ) : null}
      </QueryState>
      {record.data && !record.error ? (
        <>
          <WorkspacePanel title="Current message version">
            <QueryState
              loading={message.loading ? 'Loading message.' : undefined}
              error={
                message.error instanceof Error
                  ? message.error.message
                  : undefined
              }
              onRetry={() => void message.refetch()}
            >
              {message.data ? (
                <>
                  <p>Revision {message.data.revision}</p>
                  <h2>{message.data.subject}</h2>
                  <p style={{ whiteSpace: 'pre-wrap' }}>
                    {message.data.bodyText}
                  </p>
                </>
              ) : null}
            </QueryState>
          </WorkspacePanel>
          {record.data.state === 'draft' ? (
            <WorkspacePanel
              title="Append message version"
              description="Provide the next expected revision. The server validates the version sequence."
            >
              <OperationForm
                key={message.data?.revision ?? 'initial'}
                fields={[
                  {
                    name: 'revision',
                    label: 'Revision',
                    type: 'number',
                    initialValue: (message.data?.revision ?? 0) + 1,
                    required: true,
                  },
                  { name: 'subject', label: 'Subject', required: true },
                  {
                    name: 'bodyText',
                    label: 'Message',
                    type: 'textarea',
                    required: true,
                  },
                ]}
                submitLabel="Save message version"
                onSubmit={async (values) =>
                  unwrap(
                    await client.POST(
                      '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/message',
                      {
                        headers,
                        params,
                        body: {
                          id: formText(values['idempotencyKey']),
                          revision: Number(values['revision']),
                          subject: formText(values['subject']),
                          bodyText: formText(values['bodyText']),
                        },
                      },
                    ),
                  )
                }
                onSuccess={refresh}
              />
            </WorkspacePanel>
          ) : null}
          {record.data.state === 'draft' && message.data && !message.error ? (
            <WorkspacePanel
              title="Schedule campaign"
              description="The server freezes the approved audience and message revision. Actual delivery is handled separately by the dispatch worker."
            >
              <OperationForm
                fields={[
                  {
                    name: 'listId',
                    label: 'Authorized mailing list reference',
                    required: true,
                  },
                  {
                    name: 'scheduledAt',
                    label: 'Schedule (local date and time)',
                    type: 'datetime-local',
                    required: true,
                  },
                  {
                    name: 'confirmed',
                    label: 'Confirm the message, recipient list and schedule',
                    type: 'checkbox',
                  },
                ]}
                submitLabel="Schedule campaign"
                onSubmit={async (values) => {
                  if (!values['confirmed']) {
                    throw new Error('Confirm campaign details first.');
                  }
                  const scheduledAt = new Date(
                    formText(values['scheduledAt']),
                  );
                  if (
                    !Number.isFinite(scheduledAt.getTime()) ||
                    scheduledAt.getTime() <= Date.now()
                  ) {
                    throw new Error('Choose a future date and time.');
                  }
                  return unwrap(
                    await client.POST(
                      '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/schedule',
                      {
                        headers,
                        params,
                        body: {
                          listId: formText(values['listId']).trim(),
                          scheduledAt: scheduledAt.toISOString(),
                        },
                      },
                    ),
                  );
                }}
                onSuccess={refresh}
                successLabel="Campaign scheduled. No delivery receipt has been established."
              />
              <WorkspaceNotice tone="info">
                Mailing list and sender directories are not yet available
                through the canonical API. Use only independently confirmed
                organization-owned references.
              </WorkspaceNotice>
            </WorkspacePanel>
          ) : null}
          {record.data.state === 'scheduled' ? (
            <WorkspacePanel
              title="Prepare recipient delivery"
              description="Prepare a single recipient already in the frozen audience. Consent and suppression are evaluated by the API."
            >
              <OperationForm
                fields={[
                  {
                    name: 'recipientId',
                    label: 'Campaign recipient reference',
                    required: true,
                  },
                  {
                    name: 'confirmed',
                    label: 'Confirm preparation of this delivery',
                    type: 'checkbox',
                  },
                ]}
                submitLabel="Prepare delivery"
                onSubmit={async (values) => {
                  if (!values['confirmed']) {
                    throw new Error('Confirm delivery preparation first.');
                  }
                  return unwrap(
                    await client.POST(
                      '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/delivery-intents',
                      {
                        headers,
                        params,
                        body: {
                          recipientId: formText(values['recipientId']).trim(),
                          deliveryId: formText(values['idempotencyKey']),
                        },
                      },
                    ),
                  );
                }}
                successLabel="Delivery decision recorded, not provider acceptance."
                onSuccess={refresh}
              />
            </WorkspacePanel>
          ) : null}
          {record.data.state === 'draft' ||
          record.data.state === 'scheduled' ? (
            <WorkspacePanel title="Cancel campaign">
              <OperationForm
                fields={[
                  {
                    name: 'confirmed',
                    label: 'Confirm campaign cancellation',
                    type: 'checkbox',
                  },
                ]}
                submitTone="danger"
                submitLabel="Cancel campaign"
                onSubmit={async (values) => {
                  if (!values['confirmed'])
                    throw new Error('Confirm cancellation first.');
                  return unwrap(
                    await client.POST(
                      '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/cancellation',
                      { headers, params },
                    ),
                  );
                }}
                onSuccess={refresh}
              />
            </WorkspacePanel>
          ) : null}
        </>
      ) : null}
    </PageFrame>
  );
}
