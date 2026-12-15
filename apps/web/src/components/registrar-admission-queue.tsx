import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDateTime } from '../lib/format.js';
import {
  DirectoryTable,
  EmptyState,
  Field,
  RecordFacts,
  Select,
  Notice,
  Panel,
  StatusBadge,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { OperationForm, formText } from './operation-form.js';

type QueueItem =
  paths['/api/v1/operations/{operationId}/applications']['get']['responses'][200]['content']['application/json']['items'][number];

type Deployment =
  paths['/api/v1/deployments']['get']['responses'][200]['content']['application/json']['items'][number];

type QueueFilter = 'all' | 'pending';

export function RegistrarAdmissionQueue({
  operationId,
}: {
  operationId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [deploymentId, setDeploymentId] = useState('');
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('pending');
  const filter = deploymentId.trim();

  const deployments = useSdkQuery(
    `${scopeKey}:registrar-deployments:${operationId}`,
    async (signal) => {
      const page = await iterateCollection<Deployment>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/deployments', {
              headers,
              signal,
              params: {
                query: {
                  limit: 50,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 10, signal },
      );
      return {
        items: page.items.filter((row) => row.operationId === operationId),
        complete: page.complete,
      };
    },
  );

  const queue = useSdkQuery(
    `${scopeKey}:registrar-admissions:${operationId}:${filter}:${queueFilter}`,
    async (signal) =>
      iterateCollection<QueueItem>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/operations/{operationId}/applications', {
              headers,
              signal,
              params: {
                path: { operationId },
                query: {
                  limit: 50,
                  ...(filter ? { deploymentId: filter } : {}),
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 5, signal },
      ),
  );

  const [selectedId, setSelectedId] = useState('');

  const visibleRows = useMemo(() => {
    const items = queue.data?.items ?? [];
    if (queueFilter === 'pending') {
      return items.filter((row) => !row.decision);
    }
    return items;
  }, [queue.data, queueFilter]);

  const selected =
    visibleRows.find((item) => item.applicationId === selectedId) ??
    queue.data?.items.find((item) => item.applicationId === selectedId);

  const columns = useMemo<DirectoryColumn<QueueItem>[]>(
    () => [
      {
        id: 'applicant',
        title: 'Applicant',
        render: (row) => `${row.givenName} ${row.familyName}`,
      },
      {
        id: 'deployment',
        title: 'Deployment',
        render: (row) => (
          <Link to={`/deployments/${row.deploymentId}`}>
            {row.deploymentName}
          </Link>
        ),
      },
      {
        id: 'state',
        title: 'Application',
        render: (row) => <StatusBadge>{row.state}</StatusBadge>,
      },
      {
        id: 'decision',
        title: 'Decision',
        render: (row) => row.decision ?? 'Pending review',
      },
      {
        id: 'submitted',
        title: 'Submitted',
        render: (row) =>
          row.submittedAt ? formatDateTime(row.submittedAt) : '—',
      },
      {
        id: 'offer',
        title: 'Offer',
        render: (row) =>
          row.offerState
            ? `${row.offerState}${row.offerExpiresAt ? ` · expires ${formatDateTime(row.offerExpiresAt)}` : ''}`
            : '—',
      },
    ],
    [],
  );

  return (
    <Panel
      title="Admission applications"
      description="Operation-wide deployment applications returned by the canonical registrar queue. Review, decide, and track offers separately from Class registration or enrollment."
    >
      <div className="form-stack">
        <Field label="Deployment">
          <Select
            value={deploymentId}
            disabled={queue.loading || deployments.loading}
            onChange={(event) => {
              setDeploymentId(event.target.value);
              setSelectedId('');
            }}
          >
            <option value="">All deployments in this operation</option>
            {(deployments.data?.items ?? []).map((row) => (
              <option key={row.id} value={row.id}>
                {row.name} ({row.state})
              </option>
            ))}
          </Select>
        </Field>
        {deployments.data && !deployments.data.complete ? (
          <Notice tone="attention">
            Deployment choices may be incomplete beyond the loaded collection.
            You can still filter by deployment ID in a later slice if needed.
          </Notice>
        ) : null}
        <Field label="Queue view">
          <Select
            value={queueFilter}
            disabled={queue.loading}
            onChange={(event) => {
              setQueueFilter(event.target.value as QueueFilter);
              setSelectedId('');
            }}
          >
            <option value="pending">Awaiting registrar decision</option>
            <option value="all">All applications in scope</option>
          </Select>
        </Field>
      </div>
      <DirectoryTable
        label="Admission queue"
        caption="Select an application to record or update an authorized registrar decision."
        rows={visibleRows}
        columns={columns}
        rowKey={(row) => row.applicationId}
        loading={queue.loading ? 'Loading admission applications.' : false}
        {...(queue.error instanceof Error ? { error: queue.error.message } : {})}
        onRetry={() => void queue.refetch()}
        empty={
          <EmptyState
            title={
              queueFilter === 'pending'
                ? 'No applications awaiting decision'
                : 'No applications in scope'
            }
            description={
              queueFilter === 'pending'
                ? 'Submitted applications with a recorded decision are hidden. Switch to all applications to review history.'
                : 'Submitted deployment applications appear here when the API authorizes registrar review.'
            }
          />
        }
      />
      {queue.data?.items.length && visibleRows.length === 0 ? (
        <Notice tone="info">
          Every loaded application already has a registrar decision. Switch to
          all applications to review offers and decision history.
        </Notice>
      ) : null}
      {queue.data && !queue.data.complete ? (
        <Notice tone="attention">
          Additional applications exist beyond this page. Narrow the deployment
          filter or continue review in a later slice.
        </Notice>
      ) : null}
      {visibleRows.length ? (
        <Field label="Application to review">
          <Select
            value={selectedId}
            disabled={queue.loading}
            onChange={(event) => setSelectedId(event.target.value)}
          >
            <option value="">Select an application</option>
            {visibleRows.map((row) => (
              <option key={row.applicationId} value={row.applicationId}>
                {row.givenName} {row.familyName} · {row.deploymentName} ·{' '}
                {row.state}
                {row.decision ? ` · ${row.decision}` : ''}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {selected ? (
        <Panel
          title="Application detail and decision"
          description={`${selected.givenName} ${selected.familyName} · ${selected.deploymentName}`}
        >
          <RecordFacts
            columns={2}
            items={[
              { label: 'Application', value: selected.applicationId },
              { label: 'Person', value: selected.personId },
              {
                label: 'Deployment',
                value: (
                  <Link to={`/deployments/${selected.deploymentId}`}>
                    {selected.deploymentName}
                  </Link>
                ),
              },
              { label: 'State', value: selected.state },
              {
                label: 'Submitted',
                value: selected.submittedAt
                  ? formatDateTime(selected.submittedAt)
                  : '—',
              },
              {
                label: 'Decision',
                value: selected.decision ?? 'Pending review',
              },
              {
                label: 'Decided',
                value: selected.decidedAt
                  ? formatDateTime(selected.decidedAt)
                  : '—',
              },
              {
                label: 'Offer',
                value: selected.offerId
                  ? `${selected.offerState ?? 'issued'} (${selected.offerId})`
                  : 'No offer',
              },
              {
                label: 'Offer expires',
                value: selected.offerExpiresAt
                  ? formatDateTime(selected.offerExpiresAt)
                  : '—',
              },
            ]}
          />
          {selected.decision ? (
            <Notice tone="info">
              Current decision: {selected.decision}
              {selected.decisionReason
                ? ` — ${selected.decisionReason}`
                : null}
              {selected.decidedAt
                ? ` (${formatDateTime(selected.decidedAt)})`
                : null}
              . Authorized corrections issue a new decision through the form
              below; Class enrollment still requires a separate registration
              command with a valid admission offer when required.
            </Notice>
          ) : (
            <Notice tone="info">
              A decision creates or updates the authoritative admission record
              and may issue an offer. It does not enroll the learner in a Class.
            </Notice>
          )}
          <OperationForm
            compact
            fields={[
              {
                name: 'decision',
                label: 'Decision',
                type: 'select',
                required: true,
                options: [
                  { value: 'admit', label: 'Admit' },
                  { value: 'deny', label: 'Deny' },
                  { value: 'waitlist', label: 'Waitlist' },
                  { value: 'defer', label: 'Defer' },
                ],
              },
              {
                name: 'reason',
                label: 'Reason',
                required: true,
              },
            ]}
            submitLabel={
              selected.decision ? 'Record updated decision' : 'Record decision'
            }
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/applications/{applicationId}/decisions',
                  {
                    headers,
                    params: {
                      path: { applicationId: selected.applicationId },
                    },
                    body: {
                      decision: formText(values['decision']) as
                        | 'admit'
                        | 'deny'
                        | 'waitlist'
                        | 'defer',
                      reason: formText(values['reason']).trim(),
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  },
                ),
              )
            }
            refresh={[queue.refetch]}
          />
        </Panel>
      ) : null}
    </Panel>
  );
}