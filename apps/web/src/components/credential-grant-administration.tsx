import {
  DirectoryTable,
  EmptyState,
  StatusBadge,
  WorkspaceNotice,
  WorkspacePanel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { type paths, iterateCollection } from '@becomuna/sdk';
import { useMemo } from 'react';
import { OperationForm, formText } from './operation-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type RoleAssignment =
  paths['/api/v1/organizations/{organizationId}/role-assignments']['get']['responses'][200]['content']['application/json']['items'][number];

type Grant =
  paths['/api/v1/organizations/{organizationId}/operations/{operationId}/learner-credential-grants']['get']['responses'][200]['content']['application/json']['items'][number];

const columns: DirectoryColumn<Grant>[] = [
  { id: 'learner', title: 'Learner', render: (row) => row.learnerName },
  { id: 'class', title: 'Class', render: (row) => row.classTitle },
  {
    id: 'grantee',
    title: 'Authorized staff',
    render: (row) => row.granteeName,
  },
  {
    id: 'permission',
    title: 'Authority',
    render: (row) =>
      row.permission === 'issue_learning_credential'
        ? 'Issue credentials'
        : 'Revoke credentials',
  },
  {
    id: 'expiry',
    title: 'Valid until',
    render: (row) =>
      row.validTo ? new Date(row.validTo).toLocaleString() : 'Unavailable',
  },
  {
    id: 'state',
    title: 'State',
    render: (row) => <StatusBadge>{row.state}</StatusBadge>,
  },
];

function ScopedCredentialGrantAdministration({
  organizationId,
  operationId,
}: {
  organizationId: string;
  operationId: string;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const path = { organizationId, operationId };
  const grants = useSdkQuery(
    `${scopeKey}:credential-grants:${organizationId}:${operationId}`,
    (signal) =>
      iterateCollection<Grant>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/operations/{operationId}/learner-credential-grants',
              {
                headers,
                signal,
                params: {
                  path,
                  query: { limit: 50, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: 20, signal },
      ),
  );
  const roles = useSdkQuery(
    `${scopeKey}:credential-role-options:${organizationId}:${operationId}`,
    (signal) =>
      iterateCollection<RoleAssignment>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/role-assignments',
              {
                headers,
                signal,
                params: {
                  path: { organizationId },
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: 20, signal },
      ),
  );
  const staff = (roles.data?.items ?? []).filter(
    (row) =>
      row.state === 'active' &&
      row.scopeKind === 'operation' &&
      row.scopeId === operationId &&
      ['credential_issuer', 'credential_revoker'].includes(row.roleCode),
  );
  const items = grants.data?.items ?? [];
  return (
    <WorkspacePanel
      title="Credential access"
      description="Authorize named staff to issue or revoke a specific learner's credentials. Role assignment alone does not grant access to a learner."
    >
      <DirectoryTable
        label="Learner credential authority"
        caption="Effective authority and retained history"
        columns={columns}
        rows={items}
        rowKey={(row) => row.id}
        loading={grants.loading ? 'Loading grants.' : false}
        {...(grants.error instanceof Error
          ? { error: grants.error.message }
          : {})}
        onRetry={() => void grants.refetch()}
        empty={<EmptyState title="No credential access grants" />}
      />
      {grants.data && !grants.data.complete ? (
        <WorkspaceNotice tone="attention">
          Additional grant history may exist.
        </WorkspaceNotice>
      ) : null}
      {roles.data && !roles.data.complete ? (
        <WorkspaceNotice tone="attention">
          Additional role assignments may exist; only returned active operation
          roles can be selected.
        </WorkspaceNotice>
      ) : null}
      {roles.error instanceof Error ? (
        <WorkspaceNotice tone="danger">{roles.error.message}</WorkspaceNotice>
      ) : null}
      <OperationForm
        fields={[
          {
            name: 'classEnrollmentId',
            label: 'Learner Class enrollment ID',
            description:
              'Use the current or completed Class placement, not the person ID.',
            required: true,
          },
          {
            name: 'roleAssignmentId',
            label: 'Staff responsibility',
            type: 'select',
            required: true,
            options: staff.map((row) => ({
              value: row.assignmentId,
              label: `${row.givenName} ${row.familyName} · ${row.roleCode.replaceAll('_', ' ')}`,
            })),
          },
          {
            name: 'evidenceVersionId',
            label: 'Verified authorization document version ID',
            required: true,
          },
          {
            name: 'validTo',
            label: 'Authority expires',
            type: 'datetime-local',
            required: true,
          },
          {
            name: 'attestation',
            label: 'Institutional duty attestation',
            type: 'textarea',
            required: true,
            description:
              'Explain why access to this learner is necessary (at least 20 characters).',
          },
        ]}
        submitLabel="Grant learner credential access"
        onSubmit={async (values) => {
          const role = staff.find(
            (row) => row.assignmentId === formText(values['roleAssignmentId']),
          );
          if (!role)
            throw new Error(
              'Select an active operation credential responsibility.',
            );
          const attestation = formText(values['attestation']).trim();
          if (attestation.length < 20)
            throw new Error('Provide the institutional duty attestation.');
          const validTo = new Date(formText(values['validTo']));
          if (!Number.isFinite(validTo.getTime()) || validTo <= new Date())
            throw new Error('Choose a future expiration.');
          return unwrap(
            await client.POST(
              '/api/v1/organizations/{organizationId}/operations/{operationId}/learner-credential-grants',
              {
                headers,
                params: { path },
                body: {
                  classEnrollmentId: formText(values['classEnrollmentId']),
                  granteeId: role.personId,
                  roleAssignmentId: role.assignmentId,
                  permission:
                    role.roleCode === 'credential_issuer'
                      ? 'issue_learning_credential'
                      : 'revoke_learning_credential',
                  evidenceVersionId: formText(values['evidenceVersionId']),
                  validTo: validTo.toISOString(),
                  attestation,
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              },
            ),
          );
        }}
        onSuccess={() => void grants.refetch()}
        renderResult={() => <p>Credential access recorded.</p>}
      />
      <OperationForm
        fields={[
          {
            name: 'grantId',
            label: 'Grant to revoke',
            type: 'select',
            required: true,
            options: items
              .filter((row) => !row.revokedAt)
              .map((row) => ({
                value: row.id,
                label: `${row.learnerName} · ${row.classTitle} · ${row.granteeName}`,
              })),
          },
          {
            name: 'reason',
            label: 'Reason for revocation',
            type: 'textarea',
            required: true,
          },
        ]}
        submitLabel="Revoke credential access"
        submitTone="danger"
        onSubmit={async (values) =>
          unwrap(
            await client.POST(
              '/api/v1/organizations/{organizationId}/operations/{operationId}/learner-credential-grants/{grantId}/revocation',
              {
                headers,
                params: {
                  path: { ...path, grantId: formText(values['grantId']) },
                },
                body: { reason: formText(values['reason']).trim() },
              },
            ),
          )
        }
        onSuccess={() => void grants.refetch()}
        renderResult={() => <p>Credential access withdrawn.</p>}
      />
    </WorkspacePanel>
  );
}

export function CredentialGrantAdministration({
  organizationId,
}: {
  organizationId: string;
}) {
  const { session, scopeKey } = useSession();
  const operationId = session?.workspace.operationId;
  if (
    !session ||
    !operationId ||
    session.workspace.siteId ||
    session.workspace.organizationId !== organizationId
  ) {
    return (
      <WorkspacePanel title="Credential access">
        <WorkspaceNotice tone="info">
          Choose the operation workspace to administer learner credential
          access.
        </WorkspaceNotice>
      </WorkspacePanel>
    );
  }
  return (
    <ScopedCredentialGrantAdministration
      key={scopeKey}
      organizationId={organizationId}
      operationId={operationId}
    />
  );
}
