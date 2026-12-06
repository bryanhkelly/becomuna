import {
  DirectoryTable,
  EmptyState,
  Field,
  QueryState,
  Select,
  StatusBadge,
  WorkspaceNotice,
  WorkspacePanel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useState } from 'react';
import {
  useCredentialCommands,
  useCredentialEligibility,
  useCredentialIssuances,
  type CredentialIssuance,
  type CredentialScope,
  type CredentialVersion,
} from '../lib/credential-administration.js';
import { formatDate } from '../lib/format.js';
import {
  OperationForm,
  formText,
  type OperationField,
} from './operation-form.js';

const columns: DirectoryColumn<CredentialIssuance>[] = [
  { id: 'learner', title: 'Learner', render: (row) => row.learnerName },
  { id: 'title', title: 'Credential', render: (row) => row.title },
  {
    id: 'issued',
    title: 'Issued',
    render: (row) =>
      'issuedAt' in row
        ? formatDate(row.issuedAt, { empty: 'Not recorded' })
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

function issuanceOptions(heads: readonly CredentialIssuance[]) {
  return heads.map((row) => ({
    value: row.id,
    label: `${row.learnerName} · ${row.title}`,
  }));
}

function IssueCredentialForm({
  scope,
  versions,
  versionId,
  heads,
  refresh,
}: {
  scope: CredentialScope;
  versions: readonly CredentialVersion[];
  versionId?: string;
  heads: readonly CredentialIssuance[];
  refresh: () => Promise<void>;
}) {
  const eligible = useCredentialEligibility(scope, versionId);
  const commands = useCredentialCommands(scope);
  const items = eligible.data?.items ?? [];
  const fields: OperationField[] = [
    ...(!versionId
      ? [
          {
            name: 'versionId',
            label: 'Published credential',
            type: 'select' as const,
            required: true,
            options: versions.map((row) => ({
              value: row.id,
              label: `${row.title} · revision ${row.revision}`,
            })),
          },
        ]
      : []),
    {
      name: 'eligibleId',
      label:
        scope.kind === 'class'
          ? 'Verified learner completion'
          : 'Eligible program enrollment',
      type: 'select',
      required: true,
      options: items.map((row) => ({ value: row.id, label: row.learnerName })),
    },
    {
      name: 'priorIssuanceId',
      label: 'Replace prior award (optional)',
      type: 'select',
      options: issuanceOptions(heads),
    },
  ];
  return (
    <QueryState
      loading={
        eligible.loading
          ? 'Checking authorized completion evidence.'
          : undefined
      }
      error={
        eligible.error instanceof Error ? eligible.error.message : undefined
      }
      onRetry={() => void eligible.refetch()}
      isEmpty={
        !eligible.loading && eligible.data?.complete === true && !items.length
      }
      empty={<EmptyState title="No authorized eligible learners" />}
    >
      {eligible.data && !eligible.data.complete ? (
        <WorkspaceNotice tone="attention">
          Additional eligible learners may exist.
        </WorkspaceNotice>
      ) : null}
      {versions.length && items.length ? (
        <OperationForm
          fields={fields}
          draftKey={versionId ?? scope.id}
          submitLabel="Issue credential"
          onSubmit={(values) =>
            commands.issue({
              versionId: versionId ?? formText(values['versionId']),
              eligibleId: formText(values['eligibleId']),
              priorIssuanceId: formText(values['priorIssuanceId']) || null,
              idempotencyKey: formText(values['idempotencyKey']),
            })
          }
          onSuccess={async () => {
            await Promise.all([refresh(), eligible.refetch()]);
          }}
          renderResult={() => <p>The award issuance has been recorded.</p>}
        />
      ) : (
        <WorkspaceNotice tone="info">
          A published definition and eligible completion are required.
        </WorkspaceNotice>
      )}
    </QueryState>
  );
}

export function CredentialIssuancePanel({
  scope,
  permission,
  versions,
}: {
  scope: CredentialScope;
  permission: 'issue_learning_credential' | 'revoke_learning_credential';
  versions: readonly CredentialVersion[];
}) {
  const records = useCredentialIssuances(scope, permission);
  const commands = useCredentialCommands(scope);
  const [selected, setSelected] = useState('');
  const items = records.data?.items ?? [];
  const heads = items.filter((row) => !row.replaced);
  const published = versions.filter((row) => row.state === 'published');
  const versionId = published.some((row) => row.id === selected)
    ? selected
    : '';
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
          !records.loading && records.data?.complete === true && !items.length
        }
        empty={<EmptyState title="No issued credentials" />}
      >
        <DirectoryTable
          label="Issued credentials"
          caption="Authorized learner awards"
          columns={columns}
          rows={items}
          rowKey={(row) => row.id}
        />
      </QueryState>
      {records.data && !records.data.complete ? (
        <WorkspaceNotice tone="attention">
          Additional authorized issuance history may exist.
        </WorkspaceNotice>
      ) : null}
      {permission === 'issue_learning_credential' ? (
        scope.kind === 'class' ? (
          <IssueCredentialForm
            scope={scope}
            versions={published}
            heads={heads}
            refresh={records.refetch}
          />
        ) : (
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
              <IssueCredentialForm
                key={versionId}
                scope={scope}
                versions={published}
                versionId={versionId}
                heads={heads}
                refresh={records.refetch}
              />
            ) : null}
          </>
        )
      ) : (
        <OperationForm
          fields={[
            {
              name: 'issuanceId',
              label: 'Award to revoke',
              type: 'select',
              required: true,
              options: issuanceOptions(heads.filter((row) => !row.revokedAt)),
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
          onSubmit={(values) =>
            commands.revoke(
              formText(values['issuanceId']),
              formText(values['reason']),
            )
          }
          onSuccess={records.refetch}
          renderResult={() => <p>The issuer withdrawal has been recorded.</p>}
        />
      )}
    </WorkspacePanel>
  );
}
