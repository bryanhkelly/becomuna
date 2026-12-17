import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  DirectoryTable,
  EmptyState,
  Field,
  Inline,
  Input,
  PageFrame,
  PageHeader,
  Notice,
  Panel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useRef, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { GuardianAuthorityGrant } from '../components/guardian-authority-grant.js';
import { CredentialGrantAdministration } from '../components/credential-grant-administration.js';
import { OperationForm, formText } from '../components/operation-form.js';
import {
  CopyTextButton,
  NativeShareButton,
} from '../components/share-actions.js';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { applicationUrl, staffInvitationMessage } from '../lib/share.js';
import { useRecentDestinationScope } from '../lib/recent-destination-scope.js';
import { useRecordRecentDestination } from '../lib/recent-destinations.js';
import { institutionalScopeLink } from '../lib/person-record-links.js';
import { useSdkQuery } from '../lib/query.js';

type PersonRow = {
  personId: string;
  givenName: string;
  familyName: string;
  roleCode: string;
  scopeKind: string;
  scopeId: string;
  validFrom: string | null;
  validTo: string | null;
};

type RoleRow = PersonRow & {
  assignmentId: string;
  state: string;
  revokedAt: string | null;
};

const roleOptions = [
  'teacher',
  'registrar',
  'room_facilitator',
  'site_leader',
  'learner',
  'guardian',
  'partner_administrator',
  'organization_administrator',
  'credential_author',
  'credential_approver',
  'credential_issuer',
  'credential_revoker',
].map((value) => ({ value, label: value.replaceAll('_', ' ') }));

const scopeOptions = [
  'organization',
  'operation',
  'site',
  'network',
  'class',
].map((value) => ({ value, label: value }));

function isoDateTime(value: unknown): string {
  const text = formText(value);
  if (!text) return text;
  return new Date(text).toISOString();
}

function scopeRecord(
  organizationId: string,
  item: { scopeKind: string; scopeId: string },
) {
  const text = `${item.scopeKind}: ${item.scopeId}`;
  const link = institutionalScopeLink({
    organizationId,
    scopeKind: item.scopeKind,
    scopeId: item.scopeId,
  });
  return link ? <Link to={link.href}>{text}</Link> : text;
}

export function InstitutionalPeoplePage() {
  const { organizationId = '' } = useParams();
  const { client, scopeKey, session } = useScopedSdk();
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const [params, setParams] = useSearchParams();
  const [nameDraft, setNameDraft] = useState(params.get('name') || '');
  const [roleDraft, setRoleDraft] = useState(params.get('roleCode') || '');
  const name = params.get('name') || '';
  const roleCode = params.get('roleCode') || '';
  const cursor = params.get('cursor');
  const workspace = session?.workspace;
  const canManage =
    workspace?.state === 'resolved' &&
    workspace.organizationId === organizationId &&
    !workspace.siteScoped &&
    workspace.capabilities.includes('manage_organization');
  useRecordRecentDestination(useRecentDestinationScope(), {
    path: `/organizations/${organizationId}/people`,
    label: 'People and access',
    kind: 'administration',
  });
  const organizationName =
    workspace?.organizationId === organizationId
      ? workspace.organizationName || 'our organization'
      : 'our organization';
  const draftIds = useRef<{
    assignmentId: string;
    personId: string;
    accountId: string;
    grantId: string;
    contactId: string;
  } | null>(null);
  const invitations = useSdkQuery(
    scopeKey + ':invitations:' + organizationId,
    async (signal) =>
      canManage
        ? iterateCollection(
            async (cursor) =>
              unwrap(
                await client.GET(
                  '/api/v1/organizations/{organizationId}/invitations',
                  {
                    signal,
                    headers,
                    params: {
                      path: { organizationId },
                      query: { limit: 99, ...(cursor ? { cursor } : {}) },
                    },
                  },
                ),
              ),
            { maxPages: 10, signal },
          )
        : null,
  );
  const people = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:people:${name}:${roleCode}:${cursor || 'first'}`,
    async (signal) => {
      const response = await client.GET(
        '/api/v1/organizations/{organizationId}/people',
        {
          headers,
          signal,
          params: {
            path: { organizationId },
            query: {
              limit: 25,
              ...(name ? { name } : {}),
              ...(roleCode ? { roleCode } : {}),
              ...(cursor ? { cursor } : {}),
            },
          },
        },
      );
      return unwrap(response);
    },
  );
  const roles = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:roles`,
    async (signal) => {
      const response = await client.GET(
        '/api/v1/organizations/{organizationId}/role-assignments',
        {
          headers,
          signal,
          params: { path: { organizationId }, query: { limit: 25 } },
        },
      );
      return unwrap(response);
    },
  );

  const peopleColumns = useMemo<DirectoryColumn<PersonRow>[]>(
    () => [
      {
        id: 'name',
        title: 'Person',
        render: (item) => `${item.givenName} ${item.familyName}`,
      },
      { id: 'role', title: 'Role', render: (item) => item.roleCode },
      {
        id: 'scope',
        title: 'Scope',
        render: (item) => scopeRecord(organizationId, item),
      },
      {
        id: 'person',
        title: 'Person ID',
        render: (item) => <code>{item.personId}</code>,
      },
    ],
    [organizationId],
  );
  const roleColumns = useMemo<DirectoryColumn<RoleRow>[]>(
    () => [
      {
        id: 'name',
        title: 'Recipient',
        render: (item) => `${item.givenName} ${item.familyName}`,
      },
      { id: 'role', title: 'Role', render: (item) => item.roleCode },
      { id: 'state', title: 'State', render: (item) => item.state },
      {
        id: 'scope',
        title: 'Scope',
        render: (item) => scopeRecord(organizationId, item),
      },
      {
        id: 'assignment',
        title: 'Assignment',
        render: (item) => <code>{item.assignmentId}</code>,
      },
      {
        id: 'validity',
        title: 'Effective period',
        render: (item) =>
          `${item.validFrom || 'pending'} - ${item.validTo || 'open'}`,
      },
    ],
    [organizationId],
  );

  function filterPeople() {
    const next = new URLSearchParams();
    if (nameDraft.trim()) next.set('name', nameDraft.trim());
    if (roleDraft.trim()) next.set('roleCode', roleDraft.trim());
    setParams(next);
  }

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Institutional administration"
        title="People and access"
        subtitle="Distinct Persons, accounts, role assignments, operation placements, and effective scopes."
        breadcrumbs={
          <nav aria-label="Breadcrumb">
            <Link to="/organizations">Organizations</Link>
            <span aria-hidden="true"> / </span>
            <Link to={`/organizations/${organizationId}`}>Organization</Link>
            <span aria-hidden="true"> / </span>
            <span aria-current="page">People and access</span>
          </nav>
        }
      />
      <Notice tone="attention">
        An account, Person, role, operation placement, and Class staffing
        assignment are separate records. A role does not grant identity access,
        and an operation placement does not grant Class gradebook authority.
      </Notice>
      <Panel
        title="People directory"
        description="Bounded, server-filtered records. Duplicate names do not imply identical Persons."
      >
        <div className="directory-filters">
          <Field label="Name prefix">
            <Input
              value={nameDraft}
              onChange={(event) => setNameDraft(event.target.value)}
            />
          </Field>
          <Field label="Role code">
            <Input
              value={roleDraft}
              onChange={(event) => setRoleDraft(event.target.value)}
            />
          </Field>
          <Button type="button" variant="outline" onClick={filterPeople}>
            Apply filters
          </Button>
        </div>
        <DirectoryTable
          label="People"
          caption="People visible only within the current organization scope."
          rows={people.data?.items || []}
          columns={peopleColumns}
          rowKey={(item) =>
            `${item.personId}:${item.scopeKind}:${item.scopeId}`
          }
          loading={people.loading ? 'Loading people.' : false}
          {...(people.error instanceof Error
            ? { error: people.error.message }
            : {})}
          onRetry={() => void people.refetch()}
          empty={<EmptyState title="No people found" kind="records" />}
          pagination={
            <div className="pagination-controls">
              <Button
                type="button"
                variant="outline"
                disabled={!cursor}
                onClick={() => window.history.back()}
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!people.data?.nextCursor}
                onClick={() => {
                  if (!people.data?.nextCursor) return;
                  const next = new URLSearchParams(params);
                  next.set('cursor', people.data.nextCursor);
                  setParams(next);
                }}
              >
                Next
              </Button>
            </div>
          }
        />
      </Panel>
      <Panel
        title="Role assignments"
        description="Pending, accepted, expired, and revoked assignments with their effective scope."
      >
        <DirectoryTable
          label="Role assignments"
          caption="Authorized assignment records in deterministic order."
          rows={roles.data?.items || []}
          columns={roleColumns}
          rowKey={(item) => item.assignmentId}
          loading={roles.loading ? 'Loading role assignments.' : false}
          {...(roles.error instanceof Error
            ? { error: roles.error.message }
            : {})}
          onRetry={() => void roles.refetch()}
          empty={
            <EmptyState title="No role assignments found" kind="records" />
          }
        />
      </Panel>
      {canManage ? (
        <Panel title="Staff invitations">
          {invitations.data?.complete === false ? (
            <Notice tone="attention">
              More invitations exist beyond this list.
            </Notice>
          ) : null}
          <DirectoryTable
            label="Staff invitations"
            caption="Invitation status and access scope"
            rows={invitations.data?.items ?? []}
            rowKey={(row) => row.invitationId}
            columns={[
              {
                id: 'person',
                title: 'Recipient',
                render: (row) => (
                  <>
                    {row.givenName} {row.familyName} · {row.email}
                  </>
                ),
              },
              {
                id: 'role',
                title: 'Access',
                render: (row) => (
                  <>
                    {row.roleCode.replaceAll('_', ' ')} · {row.scopeKind}{' '}
                    {row.scopeKind === 'organization' ? null : row.scopeId}
                  </>
                ),
              },
              { id: 'status', title: 'Status', render: (row) => row.state },
              {
                id: 'dates',
                title: 'Dates',
                render: (row) => (
                  <>
                    Created {formatDateTime(row.createdAt)} ·{' '}
                    {row.withdrawnAt
                      ? 'Withdrawn'
                      : row.acceptedAt
                        ? 'Accepted'
                        : 'Expires'}{' '}
                    {formatDateTime(
                      row.withdrawnAt ?? row.acceptedAt ?? row.expiresAt,
                    )}
                  </>
                ),
              },
              {
                id: 'withdraw',
                title: 'Action',
                render: (row) =>
                  row.state === 'invited' ? (
                    <OperationForm
                      draftKey={row.invitationId}
                      compact
                      fields={[]}
                      submitTone="danger"
                      submitLabel={'Withdraw invitation for ' + row.email}
                      successLabel="Invitation withdrawn."
                      refresh={[invitations.refetch, roles.refetch]}
                      onSubmit={async () =>
                        unwrap(
                          await client.POST(
                            '/api/v1/organizations/{organizationId}/invitations/{invitationId}/withdrawal',
                            {
                              headers,
                              params: {
                                path: {
                                  organizationId,
                                  invitationId: row.invitationId,
                                },
                              },
                              body: { assignmentId: row.assignmentId },
                            },
                          ),
                        )
                      }
                    />
                  ) : null,
              },
            ]}
            loading={invitations.loading ? 'Loading invitations.' : false}
            {...(invitations.error instanceof Error
              ? { error: invitations.error.message }
              : {})}
            onRetry={() => void invitations.refetch()}
            empty={
              <EmptyState
                title="No staff invitations yet"
                description="Invite your first team member to help operate your learning site."
                kind="first-use"
                actions={
                  <Button asChild variant="default">
                    <a href="#invite-staff">Invite staff member</a>
                  </Button>
                }
              />
            }
          />
        </Panel>
      ) : null}
      {canManage ? (
        <div className="operations-grid">
          <Panel id="invite-staff" title="Invite staff">
            <OperationForm
              fields={[
                { name: 'givenName', label: 'Given name', required: true },
                { name: 'familyName', label: 'Family name', required: true },
                { name: 'email', label: 'Email', required: true },
                {
                  name: 'roleCode',
                  label: 'Role',
                  type: 'select',
                  options: roleOptions.filter(
                    (option) =>
                      option.value !== 'organization_administrator' &&
                      !option.value.startsWith('credential_'),
                  ),
                  required: true,
                },
                {
                  name: 'scopeKind',
                  label: 'Scope kind',
                  type: 'select',
                  options: scopeOptions,
                  required: true,
                },
                { name: 'scopeId', label: 'Scope ID', required: true },
              ]}
              draftKey={scopeKey + ':invite:' + organizationId}
              submitLabel="Create invitation"
              refresh={[roles.refetch, invitations.refetch]}
              onSubmit={async (values) => {
                if (draftIds.current?.assignmentId !== values.idempotencyKey)
                  draftIds.current = {
                    assignmentId: values.idempotencyKey,
                    personId: crypto.randomUUID(),
                    accountId: crypto.randomUUID(),
                    grantId: crypto.randomUUID(),
                    contactId: crypto.randomUUID(),
                  };
                const response = await client.POST(
                  '/api/v1/organizations/{organizationId}/invitations',
                  {
                    headers,
                    params: { path: { organizationId } },
                    body: {
                      ...draftIds.current,
                      givenName: formText(values['givenName']),
                      familyName: formText(values['familyName']),
                      email: formText(values['email']),
                      roleCode: formText(values['roleCode']) as
                        | 'teacher'
                        | 'registrar'
                        | 'room_facilitator'
                        | 'site_leader'
                        | 'learner'
                        | 'guardian'
                        | 'partner_administrator',
                      scopeKind: formText(values['scopeKind']) as
                        | 'organization'
                        | 'operation'
                        | 'site'
                        | 'network'
                        | 'class',
                      scopeId: formText(values['scopeId']),
                    },
                  },
                );
                return unwrap(response);
              }}
              renderResult={(result) => {
                const expires = formatDateTime(result.invitationExpiresAt);
                const message = staffInvitationMessage({
                  organizationName,
                  role: result.roleCode.replaceAll('_', ' '),
                  email: result.email,
                  code: result.invitationCode,
                  expiresAt: expires,
                  signInUrl: applicationUrl('/'),
                });
                return (
                  <>
                    <p>
                      Share this private code with {result.email} only. It
                      expires {expires}. <code>{result.invitationCode}</code>
                    </p>
                    <Inline gap="compact">
                      <CopyTextButton
                        text={result.invitationCode}
                        label="Copy invitation code"
                        manualLabel="Invitation code to copy manually"
                      />
                      <CopyTextButton
                        text={message}
                        label="Copy invitation message"
                        manualLabel="Invitation message to copy manually"
                      />
                      <NativeShareButton
                        label="Share invitation…"
                        content={{
                          title: `Invitation to ${organizationName}`,
                          text: message,
                        }}
                      />
                    </Inline>
                  </>
                );
              }}
            />
          </Panel>
          <Panel title="Assign role">
            <OperationForm
              fields={[
                { name: 'personId', label: 'Person ID', required: true },
                {
                  name: 'roleCode',
                  label: 'Role',
                  type: 'select',
                  options: roleOptions,
                  required: true,
                },
                {
                  name: 'scopeKind',
                  label: 'Scope kind',
                  type: 'select',
                  options: scopeOptions,
                  required: true,
                },
                { name: 'scopeId', label: 'Scope ID', required: true },
              ]}
              submitLabel="Assign role"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/organizations/{organizationId}/role-assignments',
                  {
                    headers,
                    params: { path: { organizationId } },
                    body: {
                      assignmentId: crypto.randomUUID(),
                      personId: formText(values['personId']),
                      roleCode: formText(values['roleCode']) as
                        | 'teacher'
                        | 'registrar'
                        | 'room_facilitator'
                        | 'site_leader'
                        | 'learner'
                        | 'guardian'
                        | 'partner_administrator'
                        | 'organization_administrator'
                        | 'credential_author'
                        | 'credential_approver'
                        | 'credential_issuer'
                        | 'credential_revoker',
                      scopeKind: formText(values['scopeKind']) as
                        | 'organization'
                        | 'operation'
                        | 'site'
                        | 'network'
                        | 'class',
                      scopeId: formText(values['scopeId']),
                    },
                  },
                );
                const result = unwrap(response);
                await roles.refetch();
                return result;
              }}
            />
          </Panel>
          <GuardianAuthorityGrant organizationId={organizationId} />
          <CredentialGrantAdministration organizationId={organizationId} />
          <Panel title="My role invitations">
            <Link to="/me/role-invitation">
              Review and accept my invitations
            </Link>
          </Panel>
          <Panel title="Revoke role assignment">
            <OperationForm
              fields={[
                {
                  name: 'assignmentId',
                  label: 'Assignment ID',
                  required: true,
                },
              ]}
              submitLabel="Revoke assignment"
              submitTone="danger"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/role-assignments/{assignmentId}/revocation',
                  {
                    headers,
                    params: {
                      path: { assignmentId: formText(values['assignmentId']) },
                    },
                  },
                );
                const result = unwrap(response);
                await roles.refetch();
                return result;
              }}
            />
          </Panel>
          <Panel title="Operation profile">
            <OperationForm
              fields={[
                { name: 'operationId', label: 'Operation ID', required: true },
                { name: 'personId', label: 'Person ID', required: true },
                { name: 'displayName', label: 'Display name', required: true },
                { name: 'localIdentifier', label: 'Local identifier' },
                { name: 'birthDate', label: 'Birth date (YYYY-MM-DD)' },
              ]}
              submitLabel="Save operation profile"
              onSubmit={async (values) => {
                const operationId = formText(values['operationId']);
                const profileId = crypto.randomUUID();
                const response = await client.PUT(
                  '/api/v1/organizations/{organizationId}/operations/{operationId}/profiles/{profileId}',
                  {
                    headers,
                    params: {
                      path: { organizationId, operationId, profileId },
                    },
                    body: {
                      personId: formText(values['personId']),
                      displayName: formText(values['displayName']),
                      ...(formText(values['localIdentifier'])
                        ? {
                            localIdentifier: formText(
                              values['localIdentifier'],
                            ),
                          }
                        : {}),
                      ...(formText(values['birthDate'])
                        ? { birthDate: formText(values['birthDate']) }
                        : {}),
                    },
                  },
                );
                return unwrap(response);
              }}
            />
          </Panel>
          <Panel title="List operation profiles">
            <OperationForm
              fields={[
                { name: 'operationId', label: 'Operation ID', required: true },
              ]}
              submitLabel="Read profiles"
              onSubmit={async (values) => {
                const response = await client.GET(
                  '/api/v1/organizations/{organizationId}/operations/{operationId}/profiles',
                  {
                    headers,
                    params: {
                      path: {
                        organizationId,
                        operationId: formText(values['operationId']),
                      },
                      query: { limit: 25 },
                    },
                  },
                );
                return unwrap(response);
              }}
            />
          </Panel>
          <Panel title="Place operation staff">
            <OperationForm
              fields={[
                { name: 'operationId', label: 'Operation ID', required: true },
                { name: 'personId', label: 'Person ID', required: true },
                {
                  name: 'role',
                  label: 'Staff role',
                  type: 'select',
                  options: [
                    'teacher',
                    'instructor',
                    'facilitator',
                    'tutor',
                    'assistant',
                    'grader',
                  ].map((value) => ({ value, label: value })),
                  required: true,
                },
                {
                  name: 'validFrom',
                  label: 'Valid from',
                  type: 'datetime-local',
                  required: true,
                },
                { name: 'validTo', label: 'Valid to', type: 'datetime-local' },
              ]}
              submitLabel="Place staff"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments',
                  {
                    headers,
                    params: {
                      path: {
                        organizationId,
                        operationId: formText(values['operationId']),
                      },
                    },
                    body: {
                      assignmentId: crypto.randomUUID(),
                      personId: formText(values['personId']),
                      role: formText(values['role']) as
                        | 'teacher'
                        | 'instructor'
                        | 'facilitator'
                        | 'tutor'
                        | 'assistant'
                        | 'grader',
                      validFrom: isoDateTime(values['validFrom']),
                      ...(formText(values['validTo'])
                        ? { validTo: isoDateTime(values['validTo']) }
                        : {}),
                    },
                  },
                );
                return unwrap(response);
              }}
            />
          </Panel>
          <Panel title="End operation staff placement">
            <OperationForm
              fields={[
                { name: 'operationId', label: 'Operation ID', required: true },
                {
                  name: 'assignmentId',
                  label: 'Assignment ID',
                  required: true,
                },
                {
                  name: 'validTo',
                  label: 'Ends at',
                  type: 'datetime-local',
                  required: true,
                },
              ]}
              submitLabel="End placement"
              submitTone="danger"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments/{assignmentId}/end',
                  {
                    headers,
                    params: {
                      path: {
                        organizationId,
                        operationId: formText(values['operationId']),
                        assignmentId: formText(values['assignmentId']),
                      },
                    },
                    body: { validTo: isoDateTime(values['validTo']) },
                  },
                );
                return unwrap(response);
              }}
            />
          </Panel>
          <Panel title="Organization account">
            <OperationForm
              fields={[
                { name: 'personId', label: 'Person ID', required: true },
              ]}
              submitLabel="Read account status"
              onSubmit={async (values) => {
                const response = await client.GET(
                  '/api/v1/organizations/{organizationId}/accounts/{personId}',
                  {
                    headers,
                    params: {
                      path: {
                        organizationId,
                        personId: formText(values['personId']),
                      },
                    },
                  },
                );
                return unwrap(response);
              }}
            />
            <OperationForm
              fields={[
                { name: 'personId', label: 'Person ID', required: true },
              ]}
              submitLabel="Disable organization access"
              submitTone="danger"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/organizations/{organizationId}/accounts/{personId}/disable',
                  {
                    headers,
                    params: {
                      path: {
                        organizationId,
                        personId: formText(values['personId']),
                      },
                    },
                  },
                );
                return unwrap(response);
              }}
            />
            <OperationForm
              fields={[
                { name: 'personId', label: 'Person ID', required: true },
              ]}
              submitLabel="Enable organization access"
              onSubmit={async (values) => {
                const response = await client.POST(
                  '/api/v1/organizations/{organizationId}/accounts/{personId}/enable',
                  {
                    headers,
                    params: {
                      path: {
                        organizationId,
                        personId: formText(values['personId']),
                      },
                    },
                  },
                );
                return unwrap(response);
              }}
            />
          </Panel>
        </div>
      ) : null}
    </PageFrame>
  );
}
