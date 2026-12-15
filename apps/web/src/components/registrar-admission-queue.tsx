import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDateTime } from '../lib/format.js';
import {
  DirectoryTable,
  EmptyState,
  Field,
  Input,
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

export function RegistrarAdmissionQueue({
  operationId,
}: {
  operationId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [deploymentId, setDeploymentId] = useState('');
  const filter = deploymentId.trim();
  const queue = useSdkQuery(
    `${scopeKey}:registrar-admissions:${operationId}:${filter}`,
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
  const selected = queue.data?.items.find(
    (item) => item.applicationId === selectedId,
  );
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
      description="Operation-wide deployment applications returned by the canonical registrar queue. This is not Class registration or enrollment."
    >
      <Field label="Filter by deployment ID (optional)">
        <Input
          value={deploymentId}
          disabled={queue.loading}
          onChange={(event) => {
            setDeploymentId(event.target.value);
            setSelectedId('');
          }}
        />
      </Field>
      <DirectoryTable
        label="Admission queue"
        caption="Select a row to record an authorized registrar decision."
        rows={queue.data?.items ?? []}
        columns={columns}
        rowKey={(row) => row.applicationId}
        loading={queue.loading ? 'Loading admission applications.' : false}
        {...(queue.error instanceof Error ? { error: queue.error.message } : {})}
        onRetry={() => void queue.refetch()}
        empty={
          <EmptyState
            title="No applications in scope"
            description="Submitted deployment applications appear here when the API authorizes registrar review."
          />
        }
      />
      {queue.data?.items.length ? (
        <Field label="Application to review">
          <Select
            value={selectedId}
            disabled={queue.loading}
            onChange={(event) => setSelectedId(event.target.value)}
          >
            <option value="">Select an application</option>
            {queue.data.items.map((row) => (
              <option key={row.applicationId} value={row.applicationId}>
                {row.givenName} {row.familyName} · {row.deploymentName} ·{' '}
                {row.state}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {queue.data && !queue.data.complete ? (
        <Notice tone="attention">
          Additional applications exist beyond this page. Narrow the deployment
          filter or continue review in a later slice.
        </Notice>
      ) : null}
      {selected ? (
        <Panel
          title="Record decision"
          description={`Application ${selected.applicationId} · ${selected.givenName} ${selected.familyName}`}
        >
          {selected.decision ? (
            <Notice tone="info">
              Current decision: {selected.decision}
              {selected.decisionReason
                ? ` — ${selected.decisionReason}`
                : null}
              {selected.decidedAt
                ? ` (${formatDateTime(selected.decidedAt)})`
                : null}
            </Notice>
          ) : (
            <Notice tone="info">
              A decision creates or updates the authoritative admission record.
              It does not enroll the learner in a Class.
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
            submitLabel="Record decision"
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
            onSuccess={() => setSelectedId('')}
            refresh={[queue.refetch]}
          />
        </Panel>
      ) : null}
    </Panel>
  );
}