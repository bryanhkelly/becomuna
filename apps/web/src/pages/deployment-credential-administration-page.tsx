import {
  Checkbox,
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

const responsibilities = [
  'author_learning_credential',
  'approve_learning_credential',
  'issue_learning_credential',
  'revoke_learning_credential',
] as const;
type Permission = (typeof responsibilities)[number];
type Version =
  paths['/api/v1/deployments/{deploymentId}/credential-versions']['get']['responses'][200]['content']['application/json']['items'][number];
type RequiredClass =
  paths['/api/v1/deployments/{deploymentId}/credential-classes']['get']['responses'][200]['content']['application/json']['items'][number];
type Enrollment =
  paths['/api/v1/deployments/{deploymentId}/credential-eligible-enrollments']['get']['responses'][200]['content']['application/json']['items'][number];
type Issuance =
  paths['/api/v1/deployments/{deploymentId}/credential-issuances']['get']['responses'][200]['content']['application/json']['items'][number];

const versionColumns: DirectoryColumn<Version>[] = [
  { id: 'title', title: 'Credential', render: (row) => row.title },
  {
    id: 'evidence',
    title: 'Required evidence',
    render: (row) =>
      row.minimumVerifiedMinutes === null
        ? `${row.requiredClassIds.length} completed Classes`
        : `${row.minimumVerifiedMinutes} verified minutes`,
  },
  { id: 'revision', title: 'Revision', render: (row) => row.revision },
  {
    id: 'state',
    title: 'State',
    render: (row) => <StatusBadge>{row.state}</StatusBadge>,
  },
];
const issuanceColumns: DirectoryColumn<Issuance>[] = [
  { id: 'title', title: 'Award', render: (row) => row.title },
  { id: 'learner', title: 'Learner', render: (row) => row.learnerName },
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

function IssueProgramAward({
  deploymentId,
  versionId,
  heads,
  refresh,
}: {
  deploymentId: string;
  versionId: string;
  heads: Issuance[];
  refresh: () => void;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const eligible = useSdkQuery(
    `${scopeKey}:deployment-award-eligible:${deploymentId}:${versionId}`,
    (signal) =>
      iterateCollection<Enrollment>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/deployments/{deploymentId}/credential-eligible-enrollments',
              {
                headers,
                signal,
                params: {
                  path: { deploymentId },
                  query: {
                    versionId,
                    limit: 50,
                    ...(cursor ? { cursor } : {}),
                  },
                },
              },
            ),
          ),
        { maxPages: 20, signal },
      ),
  );
  return (
    <QueryState
      loading={
        eligible.loading
          ? 'Checking authorized enrollment evidence.'
          : undefined
      }
      error={
        eligible.error instanceof Error ? eligible.error.message : undefined
      }
      onRetry={() => void eligible.refetch()}
      isEmpty={
        !eligible.loading &&
        eligible.data?.complete === true &&
        eligible.data.items.length === 0
      }
      empty={<EmptyState title="No eligible authorized enrollments" />}
    >
      {eligible.data && !eligible.data.complete ? (
        <WorkspaceNotice tone="attention">
          Additional eligible enrollments may exist.
        </WorkspaceNotice>
      ) : null}
      <OperationForm
        fields={[
          {
            name: 'enrollmentId',
            label: 'Eligible program enrollment',
            type: 'select',
            required: true,
            options: (eligible.data?.items ?? []).map((row) => ({
              value: row.id,
              label: row.learnerName,
            })),
          },
          {
            name: 'priorIssuanceId',
            label: 'Replace prior award (optional)',
            type: 'select',
            options: heads.map((row) => ({
              value: row.id,
              label: `${row.learnerName} · ${row.title}`,
            })),
          },
        ]}
        submitLabel="Issue credential"
        onSubmit={async (values) =>
          unwrap(
            await client.POST(
              '/api/v1/deployments/{deploymentId}/credential-issuances',
              {
                headers,
                params: { path: { deploymentId } },
                body: {
                  versionId,
                  enrollmentId: formText(values['enrollmentId']),
                  priorIssuanceId: formText(values['priorIssuanceId']) || null,
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              },
            ),
          )
        }
        onSuccess={refresh}
        renderResult={() => <p>Award recorded.</p>}
      />
    </QueryState>
  );
}

function DeploymentIssuances({
  deploymentId,
  permission,
  versions,
}: {
  deploymentId: string;
  permission: 'issue_learning_credential' | 'revoke_learning_credential';
  versions: Version[];
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const records = useSdkQuery(
    `${scopeKey}:deployment-award-issuances:${deploymentId}:${permission}`,
    (signal) =>
      iterateCollection<Issuance>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/deployments/{deploymentId}/credential-issuances',
              {
                headers,
                signal,
                params: {
                  path: { deploymentId },
                  query: {
                    permission,
                    limit: 50,
                    ...(cursor ? { cursor } : {}),
                  },
                },
              },
            ),
          ),
        { maxPages: 20, signal },
      ),
  );
  const [selected, setSelected] = useState('');
  const items = records.data?.items ?? [];
  const heads = items.filter((row) => !row.replaced);
  const published = versions.filter((row) => row.state === 'published');
  const versionId = published.some((row) => row.id === selected)
    ? selected
    : '';
  return (
    <WorkspacePanel title="Issued credentials">
      <QueryState
        loading={
          records.loading ? 'Loading authorized award history.' : undefined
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
        empty={<EmptyState title="No authorized awards" />}
      >
        <DirectoryTable
          label="Program credentials"
          caption="Deployment issuance history"
          columns={issuanceColumns}
          rows={items}
          rowKey={(row) => row.id}
        />
      </QueryState>
      {permission === 'issue_learning_credential' ? (
        <>
          <Field label="Published award definition">
            <Select
              value={versionId}
              onChange={(event) => setSelected(event.target.value)}
            >
              <option value="">Choose an award</option>
              {published.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.title}
                </option>
              ))}
            </Select>
          </Field>
          {versionId ? (
            <IssueProgramAward
              key={versionId}
              deploymentId={deploymentId}
              versionId={versionId}
              heads={heads}
              refresh={() => void records.refetch()}
            />
          ) : null}
        </>
      ) : (
        <OperationForm
          fields={[
            {
              name: 'issuanceId',
              label: 'Award',
              type: 'select',
              required: true,
              options: heads
                .filter((row) => !row.revokedAt)
                .map((row) => ({
                  value: row.id,
                  label: `${row.learnerName} · ${row.title}`,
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
                '/api/v1/deployments/{deploymentId}/credential-issuances/{issuanceId}/revoke',
                {
                  headers,
                  params: {
                    path: {
                      deploymentId,
                      issuanceId: formText(values['issuanceId']),
                    },
                  },
                  body: { reason: formText(values['reason']) },
                },
              ),
            )
          }
          onSuccess={() => void records.refetch()}
          renderResult={() => <p>Withdrawal recorded.</p>}
        />
      )}
    </WorkspacePanel>
  );
}

function DeploymentDraft({
  deploymentId,
  versions,
  refresh,
}: {
  deploymentId: string;
  versions: Version[];
  refresh: () => void;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const classes = useSdkQuery(
    `${scopeKey}:deployment-award-classes:${deploymentId}`,
    (signal) =>
      iterateCollection<RequiredClass>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/deployments/{deploymentId}/credential-classes',
              {
                headers,
                signal,
                params: {
                  path: { deploymentId },
                  query: {
                    permission: 'author_learning_credential',
                    limit: 50,
                    ...(cursor ? { cursor } : {}),
                  },
                },
              },
            ),
          ),
        { maxPages: 20, signal },
      ),
  );
  const [requiredClassIds, setRequiredClassIds] = useState<string[]>([]);
  const latest = new Map<string, Version>();
  for (const row of versions) {
    const prior = latest.get(row.definitionId);
    if (!prior || row.revision > prior.revision)
      latest.set(row.definitionId, row);
  }
  return (
    <QueryState
      loading={classes.loading ? 'Loading native Classes.' : undefined}
      error={classes.error instanceof Error ? classes.error.message : undefined}
      onRetry={() => void classes.refetch()}
    >
      <WorkspaceNotice tone="info">
        Program completion requires every selected Class. Activity awards count
        only independently verified time from the selected Classes, not
        estimated study time or attendance alone.
      </WorkspaceNotice>
      <fieldset>
        <legend>Required native Classes</legend>
        {(classes.data?.items ?? []).map((row) => (
          <label key={row.id}>
            <Checkbox
              checked={requiredClassIds.includes(row.id)}
              onChange={(event) =>
                setRequiredClassIds((current) =>
                  event.target.checked
                    ? [...current, row.id]
                    : current.filter((id) => id !== row.id),
                )
              }
            />
            {row.title}
          </label>
        ))}
      </fieldset>
      <OperationForm
        key={requiredClassIds.join(':')}
        fields={[
          {
            name: 'definitionId',
            label: 'Existing definition (optional)',
            type: 'select',
            options: [...latest.values()].map((row) => ({
              value: row.definitionId,
              label: row.title,
            })),
          },
          { name: 'title', label: 'Credential title', required: true },
          {
            name: 'kind',
            label: 'Format',
            type: 'select',
            required: true,
            options: [
              { value: 'completion_certificate', label: 'Certificate' },
              { value: 'digital_badge', label: 'Digital badge' },
            ],
          },
          {
            name: 'source',
            label: 'Evidence requirement',
            type: 'select',
            required: true,
            options: [
              {
                value: 'program_completion',
                label: 'All selected Class completions',
              },
              {
                value: 'verified_activity_time',
                label: 'Verified activity time',
              },
            ],
          },
          {
            name: 'minutes',
            label: 'Minimum verified minutes (activity only)',
            type: 'number',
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
          const source = formText(values['source']);
          if (kind !== 'completion_certificate' && kind !== 'digital_badge')
            throw new Error('Choose a credential format.');
          if (
            source !== 'program_completion' &&
            source !== 'verified_activity_time'
          )
            throw new Error('Choose an evidence requirement.');
          if (requiredClassIds.length === 0)
            throw new Error('Select at least one Class.');
          const minutes =
            source === 'verified_activity_time'
              ? Number(values['minutes'])
              : null;
          if (minutes !== null && (!Number.isFinite(minutes) || minutes <= 0))
            throw new Error('Enter positive verified minutes.');
          const definitionId = formText(values['definitionId']);
          return unwrap(
            await client.POST(
              '/api/v1/deployments/{deploymentId}/credential-versions',
              {
                headers,
                params: { path: { deploymentId } },
                body: {
                  ...(definitionId ? { definitionId } : {}),
                  title: formText(values['title']),
                  kind,
                  requiredClassIds,
                  minimumVerifiedMinutes: minutes,
                  revision: Number(values['revision']),
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              },
            ),
          );
        }}
        onSuccess={refresh}
        renderResult={() => <p>Draft created for independent approval.</p>}
      />
    </QueryState>
  );
}

function DeploymentAwardWorkspace({
  deploymentId,
  permission,
}: {
  deploymentId: string;
  permission: Permission;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey, session } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const definitions = useSdkQuery(
    `${scopeKey}:deployment-award-versions:${deploymentId}:${permission}`,
    (signal) =>
      iterateCollection<Version>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/deployments/{deploymentId}/credential-versions',
              {
                headers,
                signal,
                params: {
                  path: { deploymentId },
                  query: {
                    permission,
                    limit: 50,
                    ...(cursor ? { cursor } : {}),
                  },
                },
              },
            ),
          ),
        { maxPages: 20, signal },
      ),
  );
  const versions = definitions.data?.items ?? [];
  return (
    <div className="page-stack">
      <WorkspacePanel title="Program credential definitions">
        <QueryState
          loading={
            definitions.loading ? 'Loading authorized definitions.' : undefined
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
            caption="Versioned program and activity requirements"
            rows={versions}
            columns={versionColumns}
            rowKey={(row) => row.id}
          />
        </QueryState>
        {permission === 'author_learning_credential' ? (
          <DeploymentDraft
            deploymentId={deploymentId}
            versions={versions}
            refresh={() => void definitions.refetch()}
          />
        ) : null}
        {permission === 'approve_learning_credential' ? (
          <>
            {(['published', 'retired'] as const).map((state) => (
              <OperationForm
                key={state}
                fields={[
                  {
                    name: 'versionId',
                    label:
                      state === 'published'
                        ? 'Draft to publish'
                        : 'Version to retire',
                    type: 'select',
                    required: true,
                    options: versions
                      .filter(
                        (row) =>
                          row.authorId !== session?.actor.personId &&
                          row.state ===
                            (state === 'published' ? 'draft' : 'published'),
                      )
                      .map((row) => ({ value: row.id, label: row.title })),
                  },
                ]}
                submitLabel={
                  state === 'published'
                    ? 'Approve and publish'
                    : 'Retire version'
                }
                onSubmit={async (values) =>
                  unwrap(
                    await client.POST(
                      '/api/v1/deployments/{deploymentId}/credential-versions/{versionId}/transition',
                      {
                        headers,
                        params: {
                          path: {
                            deploymentId,
                            versionId: formText(values['versionId']),
                          },
                        },
                        body: { state },
                      },
                    ),
                  )
                }
                onSuccess={() => void definitions.refetch()}
                renderResult={() => <p>Version state updated.</p>}
              />
            ))}
          </>
        ) : null}
      </WorkspacePanel>
      {permission === 'issue_learning_credential' ||
      permission === 'revoke_learning_credential' ? (
        <DeploymentIssuances
          deploymentId={deploymentId}
          permission={permission}
          versions={versions}
        />
      ) : null}
    </div>
  );
}

export function DeploymentCredentialAdministrationPage() {
  const { deploymentId: raw = '' } = useParams();
  const deploymentId = decodeUuidPathParam(raw);
  const { session, scopeKey } = useSession();
  const available = responsibilities.filter((permission) =>
    session?.workspace.capabilities.includes(permission),
  );
  const [selected, setSelected] = useState('');
  const permission =
    available.find((item) => item === selected) ?? available[0];
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Program deployment"
        title="Program credentials"
        subtitle="Configure completion certificates and verified activity awards."
      />
      <Link to={deploymentId ? `/deployments/${deploymentId}` : '/deployments'}>
        Back to deployment
      </Link>
      {!deploymentId || !permission || session?.workspace.siteId ? (
        <WorkspaceNotice tone="info">
          Select an authorized operation workspace and credential
          responsibility.
        </WorkspaceNotice>
      ) : (
        <>
          <Field label="Credential responsibility">
            <Select
              value={permission}
              onChange={(event) => setSelected(event.target.value)}
            >
              {available.map((item) => (
                <option key={item} value={item}>
                  {item.replaceAll('_', ' ')}
                </option>
              ))}
            </Select>
          </Field>
          <DeploymentAwardWorkspace
            key={`${scopeKey}:${deploymentId}:${permission}`}
            deploymentId={deploymentId}
            permission={permission}
          />
        </>
      )}
    </PageFrame>
  );
}
