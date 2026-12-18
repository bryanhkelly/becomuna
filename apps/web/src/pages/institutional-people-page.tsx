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
  Stack,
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
import { ExpiringQualificationsPanel } from '../components/expiring-qualifications-panel.js';
import { OperationForm, formText } from '../components/operation-form.js';
import {
  personField,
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
import { personRecordHref, readableCode } from '../lib/person-record.js';
import {
  directoryCsv,
  directoryExportFilename,
  downloadCsv,
} from '../lib/person-directory-export.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';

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

type DirectoryPerson = {
  personId: string;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  roles: readonly {
    assignmentId: string;
    roleCode: string;
    scopeKind: string;
    scopeId: string;
    state: string;
  }[];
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

function directoryState(value: string | null) {
  return value === 'active' || value === 'pending' ? value : undefined;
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
  // People already in the organization under an invited email address.
  const [existingPeople, setExistingPeople] = useState<
    readonly { personId: string; givenName: string; familyName: string }[]
  >([]);
  const [nameDraft, setNameDraft] = useState(params.get('name') || '');
  const [roleDraft, setRoleDraft] = useState(params.get('roleCode') || '');
  const [siteDraft, setSiteDraft] = useState(params.get('siteId') || '');
  const [stateDraft, setStateDraft] = useState(params.get('state') || '');
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<{
    tone: 'success' | 'attention' | 'danger';
    text: string;
  }>();
  const name = params.get('name') || '';
  const roleCode = params.get('roleCode') || '';
  const siteId = params.get('siteId') || '';
  const personState = directoryState(params.get('state'));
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
  const directoryFilters: {
    name?: string;
    roleCode?: string;
    siteId?: string;
    state?: 'active' | 'pending';
  } = {
    ...(name ? { name } : {}),
    ...(roleCode ? { roleCode } : {}),
    ...(siteId ? { siteId } : {}),
    ...(personState ? { state: personState } : {}),
  };
  const people = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:person-directory:${name}:${roleCode}:${siteId}:${personState ?? ''}:${cursor || 'first'}`,
    async (signal) => {
      const response = await client.GET(
        '/api/v1/organizations/{organizationId}/person-directory',
        {
          headers,
          signal,
          params: {
            path: { organizationId },
            query: {
              limit: 25,
              ...directoryFilters,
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

  function startAssignment(item: {
    personId: string;
    givenName: string;
    familyName: string;
  }) {
    setAssignTarget({
      personId: item.personId,
      name: `${item.givenName} ${item.familyName}`,
    });
    const form = document.getElementById('assign-role');
    form?.scrollIntoView({ block: 'start' });
    form?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
  }

  const peopleColumns = useMemo<DirectoryColumn<DirectoryPerson>[]>(
    () => [
      {
        id: 'name',
        title: 'Person',
        render: (item) => (
          <Link
            to={personRecordHref(organizationId, item.personId)}
            state={{ peopleSearch: params.toString() }}
          >
            {`${item.givenName} ${item.familyName}`}
          </Link>
        ),
      },
      {
        id: 'roles',
        title: 'Roles and where they apply',
        render: (item) => (
          <Stack>
            {item.roles.map((role) => (
              <span key={role.assignmentId}>
                {readableCode(role.roleCode)}
                {' · '}
                {scopeRecord(organizationId, role, scopeNames)}
                {role.state === 'active'
                  ? null
                  : ` (${role.state === 'pending' ? 'invited' : readableCode(role.state).toLowerCase()})`}
              </span>
            ))}
          </Stack>
        ),
      },
      ...(canManage
        ? [
            {
              id: 'actions',
              title: 'Actions',
              render: (item: DirectoryPerson) => (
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
        render: (item) => (
          <Link
            to={personRecordHref(organizationId, item.personId)}
            state={{ peopleSearch: params.toString() }}
          >
            {`${item.givenName} ${item.familyName}`}
          </Link>
        ),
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
    if (siteDraft) next.set('siteId', siteDraft);
    if (stateDraft) next.set('state', stateDraft);
    setParams(next);
  }

  /** Every person matching the applied filters, saved as a CSV file. */
  async function exportPeople() {
    if (exporting) return;
    setExporting(true);
    setExportMessage(undefined);
    try {
      const all = await iterateCollection(
        async (page) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/person-directory',
              {
                headers,
                params: {
                  path: { organizationId },
                  query: {
                    limit: 99,
                    ...directoryFilters,
                    ...(page ? { cursor: page } : {}),
                  },
                },
              },
            ),
          ),
        { maxPages: 50 },
      );
      downloadCsv(
        directoryExportFilename(),
        directoryCsv(all.items, scopeNames),
      );
      setExportMessage(
        all.complete
          ? {
              tone: 'success',
              text: `Exported ${all.items.length} ${all.items.length === 1 ? 'person' : 'people'}.`,
            }
          : {
              tone: 'attention',
              text: `Exported the first ${all.items.length} people. Narrow the filters to export the rest.`,
            },
      );
    } catch (error) {
      setExportMessage({
        tone: 'danger',
        text: requestErrorMessage(
          error,
          'The directory could not be exported.',
        ),
      });
    } finally {
      setExporting(false);
    }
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
            <Link
              to={recordPath({
                kind: 'organization',
                organizationId: organizationId,
              })}
            >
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
        description="Each person appears once, with every role they hold or have been invited to. Open a person to see their full record."
      >
        <div className="directory-filters">
          <Field
            label="Search"
            description="Name, local ID, or the full email address of someone you manage."
          >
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
          <Field label="Site">
            <Select
              value={siteDraft}
              onChange={(event) => setSiteDraft(event.target.value)}
            >
              <option value="">Any site</option>
              {(scopeRecords.data?.site ?? []).map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Status">
            <Select
              value={stateDraft}
              onChange={(event) => setStateDraft(event.target.value)}
            >
              <option value="">Any status</option>
              <option value="active">Active</option>
              <option value="pending">Invited, not yet accepted</option>
            </Select>
          </Field>
          <Button type="button" variant="outline" onClick={filterPeople}>
            Apply filters
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={exporting}
            onClick={() => void exportPeople()}
          >
            {exporting ? 'Exporting…' : 'Export CSV'}
          </Button>
        </div>
        {exportMessage ? (
          <Notice tone={exportMessage.tone}>{exportMessage.text}</Notice>
        ) : null}
        {accountSignOut.outcome}
        <DirectoryTable
          label="People"
          caption="People visible only within the current organization scope."
          rows={people.data?.items || []}
          columns={peopleColumns}
          rowKey={(item) => item.personId}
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
      {canManage ? (
        <ExpiringQualificationsPanel organizationId={organizationId} />
      ) : null}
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
                    <Link
                      to={personRecordHref(organizationId, row.personId)}
                      state={{ peopleSearch: params.toString() }}
                    >
                      {row.givenName} {row.familyName}
                    </Link>{' '}
                    · {row.email}
                  </>
                ),
              },
              {
                id: 'role',
                title: 'Access',
                render: (row) => (
                  <>
                    {readableCode(row.roleCode)} ·{' '}
                    {scopeRecord(organizationId, row, scopeNames)}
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
          <Panel
            id="invite-staff"
            title="Add and invite a person"
            description="Creates the person and emails them an invitation. Someone already here keeps one record: open it and assign the new role there."
          >
            {existingPeople.length ? (
              <Notice tone="attention">
                Already in this organization:{' '}
                {existingPeople.map((person, index) => (
                  <span key={person.personId}>
                    {index ? ', ' : null}
                    <Link
                      to={`${personRecordHref(organizationId, person.personId)}?section=access`}
                    >
                      {person.givenName} {person.familyName}
                    </Link>
                  </span>
                ))}
                . Assign the role on their record instead of inviting them
                again.
              </Notice>
            ) : null}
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
                const matches = unwrap(
                  await client.GET(
                    '/api/v1/organizations/{organizationId}/person-matches',
                    {
                      headers,
                      params: {
                        path: { organizationId },
                        query: { email: formText(values['email']) },
                      },
                    },
                  ),
                ).items.filter(
                  (person) =>
                    person.established &&
                    person.personId !== draftIds.current?.personId,
                );
                setExistingPeople(matches);
                if (matches.length)
                  throw new Error(
                    'This email already belongs to a person in this organization.',
                  );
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
        </div>
      ) : null}
      {accountSignOut.dialog}
    </PageFrame>
  );
}
