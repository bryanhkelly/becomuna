import {
  DirectoryTable,
  EmptyState,
  Field,
  PageFrame,
  PageHeader,
  QueryState,
  Select,
  StatusBadge,
  WorkspaceNotice,
  WorkspacePanel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import {
  decodeUuidPathParam,
  iterateCollection,
  type paths,
} from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { OperationForm, formText } from '../components/operation-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

const permissions = [
  {
    value: 'author_learning_credential',
    label: 'Author credential definitions',
  },
  {
    value: 'approve_learning_credential',
    label: 'Approve and retire definitions',
  },
  { value: 'issue_learning_credential', label: 'Issue and replace awards' },
  { value: 'revoke_learning_credential', label: 'Revoke awards' },
] as const;

type Permission = (typeof permissions)[number]['value'];
type Version =
  paths['/api/v1/classes/{classId}/credential-versions']['get']['responses'][200]['content']['application/json']['items'][number];
type Outcome =
  paths['/api/v1/classes/{classId}/credential-eligible-outcomes']['get']['responses'][200]['content']['application/json']['items'][number];
type Issuance =
  paths['/api/v1/classes/{classId}/credential-issuances']['get']['responses'][200]['content']['application/json']['items'][number];

const versionColumns: DirectoryColumn<Version>[] = [
  { id: 'title', title: 'Credential', render: (row) => row.title },
  {
    id: 'kind',
    title: 'Type',
    render: (row) => (row.kind === 'digital_badge' ? 'Badge' : 'Certificate'),
  },
  { id: 'revision', title: 'Revision', render: (row) => row.revision },
  {
    id: 'state',
    title: 'State',
    render: (row) => <StatusBadge>{row.state}</StatusBadge>,
  },
];
const issuanceColumns: DirectoryColumn<Issuance>[] = [
  { id: 'learner', title: 'Learner', render: (row) => row.learnerName },
  { id: 'title', title: 'Credential', render: (row) => row.title },
  {
    id: 'issued',
    title: 'Issued',
    render: (row) =>
      row.issuedAt
        ? new Date(row.issuedAt).toLocaleDateString()
        : 'Not recorded',
  },
  {
    id: 'state',
    title: 'Issuance history',
    render: (row) => (
      <StatusBadge>
        {row.revokedAt ? 'Revoked' : row.replaced ? 'Replaced' : 'Issued'}
      </StatusBadge>
    ),
  },
];

function IssuanceWorkspace({
  classId,
  permission,
  versions,
}: {
  classId: string;
  permission: 'issue_learning_credential' | 'revoke_learning_credential';
  versions: Version[];
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const records = useSdkQuery(
    `${scopeKey}:award-issuances:${classId}:${permission}`,
    (signal) =>
      iterateCollection<Issuance>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/credential-issuances', {
              headers,
              signal,
              params: {
                path: { classId },
                query: { permission, limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 20, signal },
      ),
  );
  const items = records.data?.items ?? [];
  const heads = items.filter((item) => !item.replaced);
  return (
    <WorkspacePanel
      title="Issued credentials"
      description="Issuance history is not a public verification statement."
    >
      <QueryState
        loading={
          records.loading ? 'Loading authorized issuance history.' : undefined
        }
        error={
          records.error instanceof Error ? records.error.message : undefined
        }
        onRetry={() => void records.refetch()}
        isEmpty={
          !records.loading &&
          records.data?.complete === true &&
          items.length === 0
        }
        empty={<EmptyState title="No issued credentials" />}
      >
        <DirectoryTable
          label="Issued credentials"
          caption="Authorized learner awards"
          rows={items}
          columns={issuanceColumns}
          rowKey={(item) => item.id}
        />
      </QueryState>
      {records.data && !records.data.complete ? (
        <WorkspaceNotice tone="attention">
          Additional authorized issuance history may exist.
        </WorkspaceNotice>
      ) : null}
      {permission === 'issue_learning_credential' ? (
        <IssueAwardForm
          classId={classId}
          versions={versions.filter((item) => item.state === 'published')}
          heads={heads}
          refresh={() => void records.refetch()}
        />
      ) : (
        <OperationForm
          fields={[
            {
              name: 'issuanceId',
              label: 'Award to revoke',
              type: 'select',
              required: true,
              options: heads
                .filter((item) => !item.revokedAt)
                .map((item) => ({
                  value: item.id,
                  label: `${item.learnerName} · ${item.title}`,
                })),
            },
            {
              name: 'reason',
              label: 'Revocation reason',
              type: 'textarea',
              required: true,
            },
          ]}
          submitLabel="Revoke award"
          submitTone="danger"
          onSubmit={async (values) =>
            unwrap(
              await client.POST(
                '/api/v1/classes/{classId}/credential-issuances/{issuanceId}/revoke',
                {
                  headers,
                  params: {
                    path: {
                      classId,
                      issuanceId: formText(values['issuanceId']),
                    },
                  },
                  body: { reason: formText(values['reason']) },
                },
              ),
            )
          }
          onSuccess={() => void records.refetch()}
          renderResult={() => <p>The issuer withdrawal has been recorded.</p>}
        />
      )}
    </WorkspacePanel>
  );
}

function IssueAwardForm({
  classId,
  versions,
  heads,
  refresh,
}: {
  classId: string;
  versions: Version[];
  heads: Issuance[];
  refresh: () => void;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const outcomes = useSdkQuery(
    `${scopeKey}:award-outcomes:${classId}`,
    (signal) =>
      iterateCollection<Outcome>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/classes/{classId}/credential-eligible-outcomes',
              {
                headers,
                signal,
                params: {
                  path: { classId },
                  query: { limit: 50, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: 20, signal },
      ),
  );
  const items = outcomes.data?.items ?? [];
  return (
    <QueryState
      loading={
        outcomes.loading ? 'Loading verified completion outcomes.' : undefined
      }
      error={
        outcomes.error instanceof Error ? outcomes.error.message : undefined
      }
      onRetry={() => void outcomes.refetch()}
      isEmpty={
        !outcomes.loading &&
        outcomes.data?.complete === true &&
        items.length === 0
      }
      empty={<EmptyState title="No authorized eligible learners" />}
    >
      {outcomes.data && !outcomes.data.complete ? (
        <WorkspaceNotice tone="attention">
          Additional eligible outcomes may exist.
        </WorkspaceNotice>
      ) : null}
      {versions.length > 0 && items.length > 0 ? (
        <OperationForm
          fields={[
            {
              name: 'versionId',
              label: 'Published credential',
              type: 'select',
              required: true,
              options: versions.map((item) => ({
                value: item.id,
                label: `${item.title} · revision ${item.revision}`,
              })),
            },
            {
              name: 'outcomeId',
              label: 'Verified learner completion',
              type: 'select',
              required: true,
              options: items.map((item) => ({
                value: item.id,
                label: item.learnerName,
              })),
            },
            {
              name: 'priorIssuanceId',
              label: 'Replace prior award (optional)',
              type: 'select',
              options: heads.map((item) => ({
                value: item.id,
                label: `${item.learnerName} · ${item.title}`,
              })),
            },
          ]}
          submitLabel="Issue credential"
          onSubmit={async (values) =>
            unwrap(
              await client.POST(
                '/api/v1/classes/{classId}/credential-issuances',
                {
                  headers,
                  params: { path: { classId } },
                  body: {
                    versionId: formText(values['versionId']),
                    outcomeId: formText(values['outcomeId']),
                    priorIssuanceId:
                      formText(values['priorIssuanceId']) || null,
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                },
              ),
            )
          }
          onSuccess={refresh}
          renderResult={() => <p>The award issuance has been recorded.</p>}
        />
      ) : (
        <WorkspaceNotice tone="info">
          A published definition and an eligible completion are required.
        </WorkspaceNotice>
      )}
    </QueryState>
  );
}

function AwardWorkspace({
  classId,
  permission,
}: {
  classId: string;
  permission: Permission;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey, session } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const definitions = useSdkQuery(
    `${scopeKey}:award-versions:${classId}:${permission}`,
    (signal) =>
      iterateCollection<Version>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/credential-versions', {
              headers,
              signal,
              params: {
                path: { classId },
                query: { permission, limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 20, signal },
      ),
  );
  const versions = definitions.data?.items ?? [];
  const latest = new Map<string, Version>();
  for (const item of versions) {
    const previous = latest.get(item.definitionId);
    if (!previous || previous.revision < item.revision)
      latest.set(item.definitionId, item);
  }
  const approveable = versions.filter(
    (item) =>
      item.state === 'draft' && item.authorId !== session?.actor.personId,
  );
  const retireable = versions.filter(
    (item) =>
      item.state === 'published' && item.authorId !== session?.actor.personId,
  );
  return (
    <div className="page-stack">
      <WorkspacePanel title="Credential definitions">
        <QueryState
          loading={
            definitions.loading
              ? 'Loading authorized credential definitions.'
              : undefined
          }
          error={
            definitions.error instanceof Error
              ? definitions.error.message
              : undefined
          }
          onRetry={() => void definitions.refetch()}
          isEmpty={
            !definitions.loading &&
            definitions.data?.complete === true &&
            versions.length === 0
          }
          empty={<EmptyState title="No credential definitions" />}
        >
          <DirectoryTable
            label="Credential definitions"
            caption="Class credential versions"
            rows={versions}
            columns={versionColumns}
            rowKey={(row) => row.id}
          />
        </QueryState>
        {definitions.data && !definitions.data.complete ? (
          <WorkspaceNotice tone="attention">
            Additional versions may exist. The server validates the required
            next revision.
          </WorkspaceNotice>
        ) : null}
        {permission === 'author_learning_credential' ? (
          <OperationForm
            fields={[
              {
                name: 'definitionId',
                label: 'Existing definition (optional)',
                type: 'select',
                options: [...latest.values()].map((item) => ({
                  value: item.definitionId,
                  label: `${item.title} · latest revision ${item.revision}`,
                })),
              },
              { name: 'title', label: 'Credential title', required: true },
              {
                name: 'kind',
                label: 'Credential type',
                type: 'select',
                required: true,
                options: [
                  {
                    value: 'completion_certificate',
                    label: 'Certificate of completion',
                  },
                  { value: 'digital_badge', label: 'Digital badge' },
                ],
              },
              {
                name: 'revision',
                label: 'Revision',
                type: 'number',
                initialValue: 1,
                required: true,
              },
            ]}
            submitLabel="Create draft"
            onSubmit={async (values) => {
              const kind = formText(values['kind']);
              if (kind !== 'completion_certificate' && kind !== 'digital_badge')
                throw new Error('Select a credential type.');
              const definitionId = formText(values['definitionId']);
              return unwrap(
                await client.POST(
                  '/api/v1/classes/{classId}/credential-versions',
                  {
                    headers,
                    params: { path: { classId } },
                    body: {
                      ...(definitionId ? { definitionId } : {}),
                      revision: Number(values['revision']),
                      title: formText(values['title']),
                      kind,
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  },
                ),
              );
            }}
            onSuccess={() => void definitions.refetch()}
            renderResult={() => (
              <p>Draft created. An independent approver must publish it.</p>
            )}
          />
        ) : null}
        {permission === 'approve_learning_credential' ? (
          <>
            <OperationForm
              fields={[
                {
                  name: 'versionId',
                  label: 'Draft to publish',
                  required: true,
                  type: 'select',
                  options: approveable.map((item) => ({
                    value: item.id,
                    label: `${item.title} · revision ${item.revision}`,
                  })),
                },
              ]}
              submitLabel="Approve and publish"
              onSubmit={async (values) =>
                unwrap(
                  await client.POST(
                    '/api/v1/classes/{classId}/credential-versions/{versionId}/transition',
                    {
                      headers,
                      params: {
                        path: {
                          classId,
                          versionId: formText(values['versionId']),
                        },
                      },
                      body: { state: 'published' },
                    },
                  ),
                )
              }
              onSuccess={() => void definitions.refetch()}
              renderResult={() => <p>Credential version published.</p>}
            />
            <OperationForm
              fields={[
                {
                  name: 'versionId',
                  label: 'Published version to retire',
                  required: true,
                  type: 'select',
                  options: retireable.map((item) => ({
                    value: item.id,
                    label: `${item.title} · revision ${item.revision}`,
                  })),
                },
              ]}
              submitLabel="Retire version"
              submitTone="danger"
              onSubmit={async (values) =>
                unwrap(
                  await client.POST(
                    '/api/v1/classes/{classId}/credential-versions/{versionId}/transition',
                    {
                      headers,
                      params: {
                        path: {
                          classId,
                          versionId: formText(values['versionId']),
                        },
                      },
                      body: { state: 'retired' },
                    },
                  ),
                )
              }
              onSuccess={() => void definitions.refetch()}
              renderResult={() => (
                <p>
                  Credential version retired. Issued awards retain their
                  history.
                </p>
              )}
            />
          </>
        ) : null}
      </WorkspacePanel>
      {permission === 'issue_learning_credential' ||
      permission === 'revoke_learning_credential' ? (
        <IssuanceWorkspace
          classId={classId}
          permission={permission}
          versions={versions}
        />
      ) : null}
    </div>
  );
}

export function ClassCredentialAdministrationPage() {
  const { classId: rawClassId = '' } = useParams();
  const classId = decodeUuidPathParam(rawClassId);
  const { session, scopeKey } = useSession();
  const available = permissions.filter((item) =>
    session?.workspace.capabilities.includes(item.value),
  );
  const [selected, setSelected] = useState<string>('');
  const permission =
    available.find((item) => item.value === selected)?.value ??
    available[0]?.value;
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Native Class"
        title="Credential administration"
        subtitle="Configure and issue evidence-backed certificates and badges."
      />
      <Link to={classId ? `/classes/${classId}` : '/classes'}>
        Back to Class
      </Link>
      {!classId || !permission || session?.workspace.siteId ? (
        <WorkspaceNotice tone="info">
          Select an authorized organization or operation workspace with
          credential administration permission.
        </WorkspaceNotice>
      ) : (
        <>
          <Field label="Credential responsibility">
            <Select
              value={permission}
              onChange={(event) => setSelected(event.target.value)}
            >
              {available.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
          </Field>
          <AwardWorkspace
            key={`${scopeKey}:${classId}:${permission}`}
            classId={classId}
            permission={permission}
          />
        </>
      )}
    </PageFrame>
  );
}
