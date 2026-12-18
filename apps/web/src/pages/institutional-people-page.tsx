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
  Select,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useEffect, useRef, useMemo, useState } from 'react';
import {
  Link,
  useLocation,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { GuardianAuthorityGrant } from '../components/guardian-authority-grant.js';
import { useOrganizationAccountSignOut } from '../components/organization-account-sign-out.js';
import { CredentialGrantAdministration } from '../components/credential-grant-administration.js';
import { OperationForm, formText } from '../components/operation-form.js';
import {
  loadedRecordField,
  personField,
  recordField,
  scopeField,
  useScopeRecords,
} from '../components/record-selectors.js';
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
].map((value) => ({ value, label: readableCode(value) }));

const scopeOptions = [
  { value: 'organization', label: 'Whole organization' },
  { value: 'operation', label: 'Program operation' },
  { value: 'site', label: 'Site' },
  { value: 'network', label: 'Network' },
  { value: 'class', label: 'Class' },
];

function readableCode(value: string) {
  const text = value.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function isoDateTime(value: unknown): string {
  const text = formText(value);
  if (!text) return text;
  return new Date(text).toISOString();
}

const scopeKindLabel: Record<string, string> = {
  organization: 'Organization',
  operation: 'Program operation',
  site: 'Site',
  network: 'Network',
  class: 'Class',
};

function scopeRecord(
  organizationId: string,
  item: { scopeKind: string; scopeId: string },
  names: ReadonlyMap<string, string>,
) {
  const kind = scopeKindLabel[item.scopeKind] ?? readableCode(item.scopeKind);
  const name = names.get(item.scopeId);
  const text = name ? `${kind}: ${name}` : kind;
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
  const location = useLocation();
  // A person chosen from the directory prefills the role assignment form.
  const [assignTarget, setAssignTarget] = useState<{
    personId: string;
    name: string;
  }>();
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
  const recentScope = useRecentDestinationScope();
  const accountSignOut = useOrganizationAccountSignOut(organizationId);
  const ownPersonId = session?.personId;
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
  // Record the page only once the organization's people read has succeeded,
  // so a denied or failed visit never enters the account's recent list.
  useRecordRecentDestination(
    recentScope,
    people.data
      ? {
          path: `/organizations/${organizationId}/people`,
          label: 'People and access',
          kind: 'administration',
        }
      : null,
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

  const scopeRecords = useScopeRecords(organizationId);
  const scopeNames = useMemo(
    () =>
      new Map<string, string>(
        scopeRecords.data
          ? [
              ...scopeRecords.data.organization,
              ...scopeRecords.data.operation,
              ...scopeRecords.data.site,
              ...scopeRecords.data.class,
            ].map((option) => [option.value, option.label])
          : [],
      ),
    [scopeRecords.data],
  );
  useEffect(() => {
    // Links such as "Invite staff" on the organization page land on a form.
    if (!canManage || !location.hash) return;
    document
      .getElementById(decodeURIComponent(location.hash.slice(1)))
      ?.scrollIntoView({ block: 'start' });
  }, [canManage, location.hash]);

  function startAssignment(item: PersonRow) {
    setAssignTarget({
      personId: item.personId,
      name: `${item.givenName} ${item.familyName}`,
    });
    const form = document.getElementById('assign-role');
    form?.scrollIntoView({ block: 'start' });
    form?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
  }

  const peopleColumns = useMemo<DirectoryColumn<PersonRow>[]>(
    () => [
      {
        id: 'name',
        title: 'Person',
        render: (item) => `${item.givenName} ${item.familyName}`,
      },
      {
        id: 'role',
        title: 'Role',
        render: (item) => readableCode(item.roleCode),
      },
      {
        id: 'scope',
        title: 'Applies to',
        render: (item) => scopeRecord(organizationId, item, scopeNames),
      },
      ...(canManage
        ? [
            {
              id: 'actions',
              title: 'Actions',
              render: (item: PersonRow) => (
                <Inline>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => startAssignment(item)}
                  >
                    Assign role
                  </Button>
                  {item.personId === ownPersonId ? null : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        accountSignOut.start({
                          personId: item.personId,
                          name: `${item.givenName} ${item.familyName}`,
                        })
                      }
                    >
                      Sign out everywhere
                    </Button>
                  )}
                </Inline>
              ),
            },
          ]
        : []),
    ],
    [organizationId, scopeNames, canManage, ownPersonId],
  );
  const roleColumns = useMemo<DirectoryColumn<RoleRow>[]>(
    () => [
      {
        id: 'name',
        title: 'Recipient',
        render: (item) => `${item.givenName} ${item.familyName}`,
      },
      {
        id: 'role',
        title: 'Role',
        render: (item) => readableCode(item.roleCode),
      },
      {
        id: 'state',
        title: 'Status',
        render: (item) => readableCode(item.state),
      },
      {
        id: 'scope',
        title: 'Applies to',
        render: (item) => scopeRecord(organizationId, item, scopeNames),
      },
      {
        id: 'validity',
        title: 'Effective period',
        render: (item) =>
          `${item.validFrom || 'pending'} - ${item.validTo || 'open'}`,
      },
    ],
    [organizationId, scopeNames],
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
        subtitle="Find people, invite staff and manage who can do what, and where."
        breadcrumbs={
          <nav aria-label="Breadcrumb">
            <Link to="/organizations">Organizations</Link>
            <span aria-hidden="true"> / </span>
            <Link to={`/organizations/${organizationId}`}>
              {scopeRecords.data?.organization[0]?.label ?? 'Organization'}
            </Link>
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
        description="People with a role in this organization. Two people can share a name; check the role and where it applies."
      >
        <div className="directory-filters">
          <Field label="Search by name">
            <Input
              value={nameDraft}
              onChange={(event) => setNameDraft(event.target.value)}
            />
          </Field>
          <Field label="Role">
            <Select
              value={roleDraft}
              onChange={(event) => setRoleDraft(event.target.value)}
            >
              <option value="">Any role</option>
              {roleOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Button type="button" variant="outline" onClick={filterPeople}>
            Apply filters
          </Button>
        </div>
        {accountSignOut.outcome}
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
        description="Pending, accepted, expired and revoked roles, and where each applies."
      >
        <DirectoryTable
          label="Role assignments"
          caption="Role assignments in this organization."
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
                  label: 'Applies to',
                  type: 'select',
                  options: scopeOptions,
                  initialValue: 'organization',
                  required: true,
                },
                scopeField(
                  {
                    name: 'scopeId',
                    label: 'Assigned organization, site or class',
                    initialValue: organizationId,
                    required: true,
                  },
                  organizationId,
                  'scopeKind',
                ),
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
          <Panel id="assign-role" title="Assign role">
            <OperationForm
              fields={[
                personField(
                  {
                    name: 'personId',
                    label: 'Person',
                    required: true,
                    initialValue: assignTarget?.personId ?? '',
                  },
                  organizationId,
                  assignTarget ? { initialLabel: assignTarget.name } : {},
                ),
                {
                  name: 'roleCode',
                  label: 'Role',
                  type: 'select',
                  options: roleOptions,
                  required: true,
                },
                {
                  name: 'scopeKind',
                  label: 'Applies to',
                  type: 'select',
                  options: scopeOptions,
                  initialValue: 'organization',
                  required: true,
                },
                scopeField(
                  {
                    name: 'scopeId',
                    label: 'Assigned organization, site or class',
                    initialValue: organizationId,
                    required: true,
                  },
                  organizationId,
                  'scopeKind',
                ),
              ]}
              draftKey={`assign:${assignTarget?.personId ?? ''}`}
              submitLabel="Assign role"
              successLabel="Role assigned."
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
                loadedRecordField(
                  {
                    name: 'assignmentId',
                    label: 'Role assignment',
                    required: true,
                  },
                  (roles.data?.items ?? [])
                    .filter((item) => !item.revokedAt)
                    .map((item) => ({
                      value: item.assignmentId,
                      label: `${item.givenName} ${item.familyName}`,
                      description: `${readableCode(item.roleCode)} · ${readableCode(item.state)}`,
                    })),
                  'No current role assignments are listed.',
                ),
              ]}
              draftKey={`revoke:${roles.data?.items.length ?? 0}`}
              submitLabel="Revoke assignment"
              successLabel="Role assignment revoked."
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
                recordField(
                  {
                    name: 'operationId',
                    label: 'Program operation',
                    required: true,
                  },
                  organizationId,
                  'operation',
                ),
                personField(
                  { name: 'personId', label: 'Person', required: true },
                  organizationId,
                ),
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
                recordField(
                  {
                    name: 'operationId',
                    label: 'Program operation',
                    required: true,
                  },
                  organizationId,
                  'operation',
                ),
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
                recordField(
                  {
                    name: 'operationId',
                    label: 'Program operation',
                    required: true,
                  },
                  organizationId,
                  'operation',
                ),
                personField(
                  { name: 'personId', label: 'Person', required: true },
                  organizationId,
                ),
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
                recordField(
                  {
                    name: 'operationId',
                    label: 'Program operation',
                    required: true,
                  },
                  organizationId,
                  'operation',
                ),
                {
                  name: 'assignmentId',
                  label: 'Staff placement reference',
                  description: 'Shown on the placement confirmation.',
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
                personField(
                  { name: 'personId', label: 'Person', required: true },
                  organizationId,
                ),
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
                personField(
                  { name: 'personId', label: 'Person', required: true },
                  organizationId,
                ),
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
                personField(
                  { name: 'personId', label: 'Person', required: true },
                  organizationId,
                ),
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
      {accountSignOut.dialog}
    </PageFrame>
  );
}
