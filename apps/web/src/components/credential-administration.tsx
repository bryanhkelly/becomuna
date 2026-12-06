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
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  credentialResponsibilities,
  useCredentialDefinitions,
  type CredentialPermission,
  type CredentialScope,
  type CredentialVersion,
} from '../lib/credential-administration.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  ClassCredentialDraft,
  CredentialTransitionForms,
  DeploymentCredentialDraft,
} from './credential-definition-controls.js';
import { CredentialIssuancePanel } from './credential-issuance-panel.js';

const columns: DirectoryColumn<CredentialVersion>[] = [
  { id: 'title', title: 'Credential', render: (row) => row.title },
  {
    id: 'kind',
    title: 'Type',
    render: (row) => (row.kind === 'digital_badge' ? 'Badge' : 'Certificate'),
  },
  {
    id: 'evidence',
    title: 'Required evidence',
    render: (row) =>
      'requiredClassIds' in row && 'minimumVerifiedMinutes' in row
        ? row.minimumVerifiedMinutes === null
          ? `${row.requiredClassIds.length} completed Classes`
          : `${row.minimumVerifiedMinutes} verified minutes`
        : 'Class completion',
  },
  { id: 'revision', title: 'Revision', render: (row) => row.revision },
  {
    id: 'state',
    title: 'State',
    render: (row) => <StatusBadge>{row.state}</StatusBadge>,
  },
];

function CredentialWorkspace({
  scope,
  permission,
}: {
  scope: CredentialScope;
  permission: CredentialPermission;
}) {
  const definitions = useCredentialDefinitions(scope, permission);
  const versions = definitions.data?.items ?? [];
  return (
    <div className="page-stack">
      <WorkspacePanel
        title={
          scope.kind === 'class'
            ? 'Credential definitions'
            : 'Program credential definitions'
        }
      >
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
            !versions.length
          }
          empty={<EmptyState title="No credential definitions" />}
        >
          <DirectoryTable
            label="Credential definitions"
            caption={
              scope.kind === 'class'
                ? 'Class credential versions'
                : 'Versioned program and activity requirements'
            }
            rows={versions}
            columns={columns}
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
          scope.kind === 'class' ? (
            <ClassCredentialDraft
              scope={scope}
              versions={versions}
              refresh={definitions.refetch}
            />
          ) : (
            <DeploymentCredentialDraft
              deploymentId={scope.id}
              versions={versions}
              refresh={definitions.refetch}
            />
          )
        ) : null}
        {permission === 'approve_learning_credential' ? (
          <CredentialTransitionForms
            scope={scope}
            versions={versions}
            refresh={definitions.refetch}
          />
        ) : null}
      </WorkspacePanel>
      {permission === 'issue_learning_credential' ||
      permission === 'revoke_learning_credential' ? (
        <CredentialIssuancePanel
          scope={scope}
          permission={permission}
          versions={versions}
        />
      ) : null}
    </div>
  );
}

export function CredentialAdministration({
  kind,
  id,
}: {
  kind: CredentialScope['kind'];
  id: string | undefined | null;
}) {
  const { session, scopeKey } = useScopedSdk();
  const available = credentialResponsibilities.filter((item) =>
    session?.workspace.capabilities.includes(item.value),
  );
  const [selected, setSelected] = useState('');
  const permission =
    available.find((item) => item.value === selected)?.value ??
    available[0]?.value;
  const isClass = kind === 'class';
  const base = isClass ? '/classes' : '/deployments';
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow={isClass ? 'Native Class' : 'Program deployment'}
        title={isClass ? 'Credential administration' : 'Program credentials'}
        subtitle={
          isClass
            ? 'Configure and issue evidence-backed certificates and badges.'
            : 'Configure completion certificates and verified activity awards.'
        }
      />
      <Link to={id ? `${base}/${id}` : base}>
        {isClass ? 'Back to Class' : 'Back to deployment'}
      </Link>
      {!id || !permission || session?.workspace.siteId ? (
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
          <CredentialWorkspace
            key={`${scopeKey}:${kind}:${id}:${permission}`}
            scope={{ kind, id }}
            permission={permission}
          />
        </>
      )}
    </PageFrame>
  );
}
