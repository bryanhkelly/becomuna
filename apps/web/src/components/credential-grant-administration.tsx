import { momentOfInput } from '../lib/calendar-time.js';
import {
  DirectoryTable,
  EmptyState,
  StatusBadge,
  Notice,
  Panel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { type paths, iterateCollection } from '@becomuna/sdk';
import { Link } from 'react-router-dom';
import { classRecordLink } from '../lib/person-record-links.js';
import { OperationForm, formText } from './operation-form.js';
import { documentField } from './document-choice.js';
import { choiceField } from './record-choice.js';
import { unwrap } from '../lib/api.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { formatDateTime } from '../lib/format.js';

type RoleAssignment =
  paths['/api/v1/organizations/{organizationId}/role-assignments']['get']['responses'][200]['content']['application/json']['items'][number];

type Grant =
  paths['/api/v1/organizations/{organizationId}/operations/{operationId}/learner-credential-grants']['get']['responses'][200]['content']['application/json']['items'][number];

const columns: DirectoryColumn<Grant>[] = [
  { id: 'learner', title: 'Learner', render: (row) => row.learnerName },
  {
    id: 'class',
    title: 'Class',
    render: (row) => (
      <Link to={classRecordLink(row.classId).href}>{row.classTitle}</Link>
    ),
  },
  {
    id: 'grantee',
    title: 'Staff',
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
      row.validTo ? formatDateTime(row.validTo) : 'Unavailable',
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
  const { client, headers, scopeKey } = useScopedSdk();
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
    <Panel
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
        <Notice tone="attention">Additional grant history may exist.</Notice>
      ) : null}
      {roles.data && !roles.data.complete ? (
        <Notice tone="attention">
          Additional role assignments may exist; only returned active operation
          roles can be selected.
        </Notice>
      ) : null}
      {roles.error instanceof Error ? (
        <Notice tone="danger">{roles.error.message}</Notice>
      ) : null}
      <OperationForm
        fields={[
          choiceField(
            {
              name: 'classEnrollmentId',
              label: 'Learner and class',
              description: 'A current or completed class of the learner.',
              required: true,
            },
            organizationId,
            'class_placement',
            { relatedId: operationId },
          ),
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
          documentField(
            {
              name: 'evidenceVersionId',
              label: 'Verified authorization document',
              description:
                'Choose one kept by this program, or upload it here.',
              required: true,
            },
            organizationId,
            { relatedId: operationId },
          ),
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
          const validTo = momentOfInput(values['validTo']);
          if (!validTo || validTo <= new Date())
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
        onSuccess={grants.refetch}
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
        onSuccess={grants.refetch}
        renderResult={() => <p>Credential access withdrawn.</p>}
      />
    </Panel>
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
    session.workspace.siteScoped ||
    session.workspace.organizationId !== organizationId
  ) {
    return (
      <Panel title="Credential access">
        <Notice tone="info">
          Choose the operation workspace to administer learner credential
          access.
        </Notice>
      </Panel>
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
