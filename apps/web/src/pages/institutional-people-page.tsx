import {
  nextRoleDraft,
  roleScopeChoices,
} from '../lib/organization-structure.js';
import { useOrganizationStructure } from '../lib/use-organization-structure.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  Drawer,
  EmptyState,
  EntityPicker,
  Stack,
  TagPicker,
  Inline,
  PersonInspector,
  QueryState,
  RailNavigation,
  type PageCommandState,
} from '@becomuna/brentwood';
import {
  type PeopleInvitationDraft,
  type PeopleRecordReference,
  type PeopleRoleAssignmentDraft,
  type PeopleRoleAssignmentRow,
  type PeopleStaffInvitationRow,
  PeopleDirectoryPage as PeopleDirectoryView,
  type PeopleDirectoryRow,
} from '@becomuna/brentwood/pages';
import { iterateCollection } from '@becomuna/sdk';
import { useEffect, useRef, useMemo, useState } from 'react';
import type { OrganizationPeopleProps } from '../lib/organization-people.js';
import { organizationView } from '../lib/my-people-presentation.js';
import { useMessageHref } from '../lib/private-messages.js';
import { useLocation, useSearchParams } from 'react-router-dom';
import { GuardianAuthorityGrant } from '../components/guardian-authority-grant.js';
import {
  CirclesCommandNotice,
  NewNameForm,
  usePeopleCircles,
} from '../components/people-circles.js';
import { useOrganizationAccountSignOutState } from '../components/organization-account-sign-out.js';
import { CredentialGrantAdministration } from '../components/credential-grant-administration.js';
import { ExpiringQualificationsPanel } from '../components/expiring-qualifications-panel.js';
import {
  PersonSelector,
  ScopeSelector,
  useScopeRecords,
} from '../components/record-selectors.js';
import {
  CopyTextButton,
  NativeShareButton,
} from '../components/share-actions.js';
import {
  choiceError,
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { unwrap } from '../lib/api.js';
import { formatDate, formatDateTime } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import {
  applicationUrl,
  staffInvitationDelivery,
  staffInvitationMessage,
} from '../lib/share.js';
import { institutionalScopeLink } from '../lib/person-record-links.js';
import {
  enrollmentRole,
  personName,
  personRecordHref,
  readableCode,
  stateTone,
} from '../lib/person-record.js';
import {
  directoryCsv,
  directoryExportFilename,
  downloadCsv,
} from '../lib/person-directory-export.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { useSdkQuery } from '../lib/query.js';
import { SavedViews } from '../components/saved-views.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { launchReturnHref } from '../lib/launch-setup.js';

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
  enrollmentState: 'enrolled' | 'former' | null;
  /** Present when the people view answered; absent from the plain directory. */
  tags?: readonly { id: string; label: string; audience: string }[];
  favorite?: boolean;
};

type RoleRow = PersonRow & {
  assignmentId: string;
  state: string;
  revokedAt: string | null;
};

type InvitationResult = {
  invitationExpiresAt: string;
  roleCode: string;
  email: string;
  invitationCode: string;
  emailDelivery: Parameters<typeof staffInvitationDelivery>[0];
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
  'safeguarding_team',
  'health_staff',
  'support_coordinator',
  'finance',
].map((value) => ({ value, label: readableCode(value) }));

const inviteRoleOptions = roleOptions.filter(
  (option) =>
    ![
      'organization_administrator',
      'safeguarding_team',
      'health_staff',
      'support_coordinator',
      'finance',
    ].includes(option.value) && !option.value.startsWith('credential_'),
);

const scopeOptions = [
  { value: 'organization', label: 'Whole organization' },
  { value: 'operation', label: 'Program operation' },
  { value: 'site', label: 'Site' },
  { value: 'network', label: 'Network' },
  { value: 'class', label: 'Class' },
];

/** Everyday views of the directory; each is one account state, or none. */
const stateViews = [
  { id: 'all', label: 'All people' },
  { id: 'active', label: 'Active' },
  { id: 'pending', label: 'Invited, not yet accepted' },
  { id: 'former', label: 'Former learners' },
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
): PeopleRecordReference {
  const kind = scopeKindLabel[item.scopeKind] ?? readableCode(item.scopeKind);
  const name = names.get(item.scopeId);
  const label = name ? `${kind}: ${name}` : kind;
  const link = institutionalScopeLink({
    organizationId,
    scopeKind: item.scopeKind,
    scopeId: item.scopeId,
  });
  return link ? { label, href: link.href } : { label };
}

function enrollmentRoles(item: DirectoryPerson, organizationName: string) {
  const enrollment = enrollmentRole(item);
  return enrollment ? [{ ...enrollment, scope: organizationName }] : [];
}

function directoryState(value: string | null) {
  return value === 'active' || value === 'pending' || value === 'former'
    ? value
    : undefined;
}

/**
 * One organization inside People: its directory, invitations and access
 * tools. `placeGroups` keep the rest of People one choice away.
 */
export function InstitutionalPeoplePage({
  organizationId,
  organizationName,
  actions,
  placeGroups,
  onSelectPlace,
}: OrganizationPeopleProps) {
  const { client, scopeKey, session } = useScopedSdk();
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const place = organizationView(organizationId);
  const structure = useOrganizationStructure(organizationId).data;
  const [params, setParams] = useSearchParams();
  const returnToLaunch = launchReturnHref(params);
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
  const [invitation, setInvitation] = useState<InvitationResult>();
  const [nameDraft, setNameDraft] = useState(params.get('name') || '');
  const [siteDraft, setSiteDraft] = useState(params.get('siteId') || '');
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<{
    tone: 'success' | 'attention' | 'danger';
    text: string;
  }>();
  const [withdrawingId, setWithdrawingId] = useState<string>();
  const name = params.get('name') || '';
  const roleCode = params.get('roleCode') || '';
  const siteId = params.get('siteId') || '';
  const personState = directoryState(params.get('state'));
  const tagFilter = params.get('tag') || '';
  const listFilter = params.get('list') || '';
  const favoritesOnly = params.get('favorites') === '1';
  const cursor = params.get('cursor');
  // The person open beside the directory, kept in the address so Back closes it.
  const openPersonId = params.get('person') || '';
  const currentView = tagFilter
    ? 'tag:' + tagFilter
    : listFilter
      ? 'list:' + listFilter
      : favoritesOnly
        ? 'favorites'
        : roleCode
          ? 'role:' + roleCode
          : (personState ?? 'all');
  const [editingTags, setEditingTags] = useState(false);
  const [tagQuery, setTagQuery] = useState('');
  const [listQuery, setListQuery] = useState('');
  const workspace = session?.workspace;
  const canManage =
    workspace?.state === 'resolved' &&
    workspace.organizationId === organizationId &&
    !workspace.siteScoped &&
    workspace.capabilities.includes('manage_organization');
  const signOut = useOrganizationAccountSignOutState(organizationId);
  const withdrawal = useSdkMutation<unknown>();
  const ownPersonId = session?.personId;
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
    state?: 'active' | 'pending' | 'former';
  } = {
    ...(name ? { name } : {}),
    ...(roleCode ? { roleCode } : {}),
    ...(siteId ? { siteId } : {}),
    ...(personState ? { state: personState } : {}),
  };
  const circleFilters: {
    tagId?: string;
    listId?: string;
    favorites?: boolean;
  } = {
    ...(tagFilter ? { tagId: tagFilter } : {}),
    ...(listFilter ? { listId: listFilter } : {}),
    ...(favoritesOnly ? { favorites: true } : {}),
  };
  const inCircle = !!(tagFilter || listFilter || favoritesOnly);
  const people = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:people-view:${name}:${roleCode}:${siteId}:${personState ?? ''}:${tagFilter}:${listFilter}:${favoritesOnly}:${cursor || 'first'}`,
    async (signal) => {
      const query = {
        limit: 25,
        ...directoryFilters,
        ...(cursor ? { cursor } : {}),
      };
      const view = await client.GET(
        '/api/v1/organizations/{organizationId}/people-view',
        {
          headers,
          signal,
          params: {
            path: { organizationId },
            query: { ...query, ...circleFilters },
          },
        },
      );
      // An API without the people view still serves the plain directory;
      // circle views need the people view and report its failure.
      if (view.response.ok || inCircle) return unwrap(view);
      return unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/person-directory',
          { headers, signal, params: { path: { organizationId }, query } },
        ),
      );
    },
  );
  const circles = usePeopleCircles({
    client,
    scopeKey,
    organizationId,
    headers,
  });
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

  const openRecord = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:person:${openPersonId || 'none'}`,
    async (signal) =>
      openPersonId
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/people/{personId}',
              {
                signal,
                headers,
                params: { path: { organizationId, personId: openPersonId } },
              },
            ),
          )
        : null,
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

  function filterPeople() {
    const next = new URLSearchParams({ view: place });
    if (nameDraft.trim()) next.set('name', nameDraft.trim());
    if (roleCode) next.set('roleCode', roleCode);
    if (siteDraft) next.set('siteId', siteDraft);
    if (personState) next.set('state', personState);
    if (tagFilter) next.set('tag', tagFilter);
    if (listFilter) next.set('list', listFilter);
    if (favoritesOnly) next.set('favorites', '1');
    setParams(next);
  }

  /** A rail view replaces the current view and keeps the search and site. */
  function selectView(view: string) {
    if (
      placeGroups.some((group) => group.items.some((item) => item.id === view))
    ) {
      onSelectPlace(view);
      return;
    }
    const next = new URLSearchParams({ view: place });
    if (name) next.set('name', name);
    if (siteId) next.set('siteId', siteId);
    if (view.startsWith('role:')) next.set('roleCode', view.slice(5));
    else if (view.startsWith('tag:')) next.set('tag', view.slice(4));
    else if (view.startsWith('list:')) next.set('list', view.slice(5));
    else if (view === 'favorites') next.set('favorites', '1');
    else if (view !== 'all') next.set('state', view);
    setParams(next);
  }

  function openPerson(personId: string | undefined) {
    const next = new URLSearchParams(params);
    if (personId) next.set('person', personId);
    else next.delete('person');
    setEditingTags(false);
    setParams(next, { replace: !!personId === !!openPersonId });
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
  const exportCommand: PageCommandState = exporting
    ? { kind: 'pending' }
    : exportMessage
      ? {
          kind: exportMessage.tone === 'danger' ? 'failed' : 'accepted',
          detail: exportMessage.text,
        }
      : { kind: 'idle' };

  const invite = useAdministrationForm<PeopleInvitationDraft, InvitationResult>(
    {
      initial: {
        givenName: '',
        familyName: '',
        email: '',
        roleCode: '',
        scopeKind: 'organization',
        scopeId: organizationId,
      },
      draftKey: scopeKey + ':invite:' + organizationId,
      validate: (draft) =>
        formErrors({
          givenName: requiredError(draft.givenName),
          familyName: requiredError(draft.familyName),
          email: requiredError(draft.email),
          roleCode: choiceError(draft.roleCode, inviteRoleOptions, true),
          scopeKind: choiceError(draft.scopeKind, scopeOptions, true),
          scopeId: requiredError(draft.scopeId),
        }),
      accepted: 'Changes saved.',
      submit: async (draft, idempotencyKey) => {
        const matches = unwrap(
          await client.GET(
            '/api/v1/organizations/{organizationId}/person-matches',
            {
              headers,
              params: {
                path: { organizationId },
                query: { email: draft.email },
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
        if (draftIds.current?.assignmentId !== idempotencyKey)
          draftIds.current = {
            assignmentId: idempotencyKey,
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
              givenName: draft.givenName,
              familyName: draft.familyName,
              email: draft.email,
              roleCode: draft.roleCode as
                | 'teacher'
                | 'registrar'
                | 'room_facilitator'
                | 'site_leader'
                | 'learner'
                | 'guardian'
                | 'partner_administrator',
              scopeKind: draft.scopeKind as
                'organization' | 'operation' | 'site' | 'network' | 'class',
              scopeId: draft.scopeId,
              emailInvitation: true,
            },
          },
        );
        return unwrap(response);
      },
      onAccepted: (result) => setInvitation(result),
      refresh: [roles.refetch, invitations.refetch],
    },
  );
  const assignRole = useAdministrationForm<PeopleRoleAssignmentDraft>({
    initial: {
      personId: assignTarget?.personId ?? '',
      roleCode: '',
      scopeKind: 'organization',
      scopeId: organizationId,
    },
    draftKey: `assign:${assignTarget?.personId ?? ''}`,
    validate: (draft) =>
      formErrors({
        personId: requiredError(draft.personId),
        roleCode: choiceError(draft.roleCode, roleOptions, true),
        scopeKind: choiceError(draft.scopeKind, scopeOptions, true),
        scopeId: requiredError(draft.scopeId),
      }),
    accepted: 'Role assigned.',
    submit: async (draft) => {
      const response = await client.POST(
        '/api/v1/organizations/{organizationId}/role-assignments',
        {
          headers,
          params: { path: { organizationId } },
          body: {
            assignmentId: crypto.randomUUID(),
            personId: draft.personId,
            roleCode: draft.roleCode as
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
              | 'credential_revoker'
              | 'safeguarding_team'
              | 'health_staff'
              | 'support_coordinator'
              | 'finance',
            scopeKind: draft.scopeKind as
              'organization' | 'operation' | 'site' | 'network' | 'class',
            scopeId: draft.scopeId,
          },
        },
      );
      const result = unwrap(response);
      await roles.refetch();
      return result;
    },
  });

  function withdrawInvitation(invitationId: string) {
    const row = invitations.data?.items.find(
      (item) => item.invitationId === invitationId,
    );
    if (!row) return;
    setWithdrawingId(invitationId);
    void withdrawal.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/invitations/{invitationId}/withdrawal',
            {
              headers,
              params: { path: { organizationId, invitationId } },
              body: { assignmentId: row.assignmentId },
            },
          ),
        ),
      {
        intent: `withdraw-invitation:${invitationId}`,
        refresh: [invitations.refetch, roles.refetch],
      },
    );
  }
  const withdrawalCommand: PageCommandState = withdrawal.pending
    ? { kind: 'pending' }
    : withdrawal.error != null
      ? {
          kind: 'failed',
          detail: `Changes were not saved. ${requestErrorMessage(withdrawal.error, 'The invitation could not be withdrawn.')}`,
        }
      : withdrawal.accepted
        ? {
            kind: 'accepted',
            detail:
              withdrawal.refreshError != null
                ? 'Invitation withdrawn. This page could not refresh; reload it before making another change.'
                : 'Invitation withdrawn.',
          }
        : { kind: 'idle' };

  // Person links carry the applied directory search, so the person record
  // can lead back to the same filtered directory.
  const directorySearch = params.toString();
  const directoryPeople = (people.data?.items ??
    []) as readonly DirectoryPerson[];
  const rows: PeopleDirectoryRow[] = directoryPeople.map((item) => ({
    id: item.personId,
    name: `${item.givenName} ${item.familyName}`,
    role: '',
    scope: '',
    profileHref:
      personRecordHref(organizationId, item.personId) +
      (directorySearch ? `?people=${encodeURIComponent(directorySearch)}` : ''),
    ...(item.tags
      ? { tags: item.tags.map((tag) => ({ id: tag.id, label: tag.label })) }
      : {}),
    roles: [
      ...enrollmentRoles(item, organizationName),
      ...item.roles.map((role) => {
        const scope = scopeRecord(organizationId, role, scopeNames);
        return {
          id: role.assignmentId,
          role: readableCode(role.roleCode),
          scope: scope.label,
          ...(scope.href ? { scopeHref: scope.href } : {}),
          ...(role.state === 'active'
            ? {}
            : {
                state:
                  role.state === 'pending'
                    ? 'invited'
                    : readableCode(role.state).toLowerCase(),
              }),
        };
      }),
    ],
  }));
  const personById = new Map(
    directoryPeople.map((item) => [item.personId, item]),
  );
  const roleRows: PeopleRoleAssignmentRow[] = (
    (roles.data?.items ?? []) as readonly RoleRow[]
  ).map((item) => ({
    id: item.assignmentId,
    person: {
      label: `${item.givenName} ${item.familyName}`,
      href: personRecordHref(organizationId, item.personId),
    },
    role: readableCode(item.roleCode),
    status: readableCode(item.state),
    scope: scopeRecord(organizationId, item, scopeNames),
    effectivePeriod: `${formatDate(item.validFrom, { empty: 'Not started' })} to ${formatDate(item.validTo, { empty: 'no end date' })}`,
  }));
  const invitationRows: PeopleStaffInvitationRow[] = (
    invitations.data?.items ?? []
  ).map((row) => ({
    id: row.invitationId,
    person: {
      label: `${row.givenName} ${row.familyName}`,
      href: personRecordHref(organizationId, row.personId),
    },
    email: row.email,
    role: readableCode(row.roleCode),
    scope: scopeRecord(organizationId, row, scopeNames),
    status: row.state,
    dates: `Created ${formatDateTime(row.createdAt)} · ${
      row.withdrawnAt ? 'Withdrawn' : row.acceptedAt ? 'Accepted' : 'Expires'
    } ${formatDateTime(row.withdrawnAt ?? row.acceptedAt ?? row.expiresAt)}`,
    withdrawable: row.state === 'invited',
  }));

  const invitationResult = invitation
    ? (() => {
        const expires = formatDateTime(invitation.invitationExpiresAt);
        const message = staffInvitationMessage({
          organizationName,
          role: invitation.roleCode.replaceAll('_', ' '),
          email: invitation.email,
          code: invitation.invitationCode,
          expiresAt: expires,
          signInUrl: applicationUrl('/'),
        });
        return (
          <>
            <p>
              {staffInvitationDelivery(
                invitation.emailDelivery,
                invitation.email,
              )}{' '}
              It expires {expires}. <code>{invitation.invitationCode}</code>
            </p>
            <Inline gap="compact">
              <CopyTextButton
                text={invitation.invitationCode}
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
      })()
    : undefined;

  const nextCursor = people.data?.nextCursor;
  const directoryRow = rows.find((row) => row.id === openPersonId);
  const record = openRecord.data;
  const profileHref =
    personRecordHref(organizationId, openPersonId) +
    (directorySearch ? `?people=${encodeURIComponent(directorySearch)}` : '');
  const counted = (item: { id: string; label: string }) => {
    const count = circles.counts.get(item.id);
    return count === undefined ? item : { ...item, count };
  };
  const everydayViews = [
    ...stateViews,
    ...(circles.counts.has('favorites')
      ? [{ id: 'favorites', label: 'Favorites' }]
      : []),
  ].map(counted);
  const activeTags = circles.tags.filter((tag) => !tag.archivedAt);
  const tagViews = activeTags.map((tag) => ({
    id: 'tag:' + tag.id,
    label: tag.label,
    count: tag.personCount,
  }));
  const listViews = circles.lists.map((list) => ({
    id: 'list:' + list.id,
    label: list.name,
    count: list.memberCount,
  }));
  const views = [
    ...everydayViews,
    ...roleOptions.map((option) => ({ id: 'role:' + option.value, ...option })),
    ...tagViews,
    ...listViews,
  ];
  const navigation = (
    <RailNavigation
      label="People views"
      current={currentView}
      onSelect={selectView}
      groups={[
        ...placeGroups,
        { id: 'everyday', title: organizationName, items: everydayViews },
        {
          id: 'roles',
          title: 'By role',
          items: roleOptions
            .map((option) => ({
              id: 'role:' + option.value,
              label: option.label,
            }))
            .map(counted),
        },
        ...(circles.tagsAvailable
          ? [
              {
                id: 'tags',
                title: 'Tags',
                items: tagViews,
                empty: 'No tags yet.',
                ...(canManage
                  ? {
                      action: (
                        <NewNameForm
                          label="Tag name"
                          buttonLabel="New tag"
                          disabled={circles.command.pending}
                          onSave={circles.createTag}
                        />
                      ),
                    }
                  : {}),
              },
            ]
          : []),
        ...(circles.listsAvailable
          ? [
              {
                id: 'lists',
                title: 'My lists',
                items: listViews,
                empty: 'No saved lists yet.',
                action: (
                  <NewNameForm
                    label="List name"
                    buttonLabel="New list"
                    disabled={circles.command.pending}
                    onSave={circles.createList}
                  />
                ),
              },
            ]
          : []),
      ]}
    />
  );
  const refreshPeople = [people.refetch];
  const openPersonRow = directoryPeople.find(
    (item) => item.personId === openPersonId,
  );
  const openTags = openPersonRow?.tags;
  const openFavorite = openPersonRow?.favorite;
  const tagOptions = activeTags
    .filter((tag) =>
      tag.label.toLowerCase().includes(tagQuery.trim().toLowerCase()),
    )
    .map((tag) => ({
      id: tag.id,
      label: tag.label,
      ...(tag.audience === 'admin' ? { detail: 'Administrators only' } : {}),
    }));
  const listOptions = circles.lists
    .filter((list) =>
      list.name.toLowerCase().includes(listQuery.trim().toLowerCase()),
    )
    .map((list) => ({ id: list.id, label: list.name }));
  function changeTags(ids: readonly string[]) {
    const before = new Set((openTags ?? []).map((tag) => tag.id));
    const after = new Set(ids);
    const added = ids.find((id) => !before.has(id));
    const removed = [...before].find((id) => !after.has(id));
    const tagId = added ?? removed;
    if (tagId) void circles.setTag(openPersonId, tagId, !!added, refreshPeople);
  }
  const openMessageHref = useMessageHref(
    openPersonId || undefined,
    organizationId,
  );
  const personDrawer = (
    <Drawer
      title="Person summary"
      open={!!openPersonId}
      onClose={() => openPerson(undefined)}
    >
      {openPersonId && (
        <QueryState
          state={queryView(openRecord, 'Loading person.')}
          onRetry={() => void openRecord.refetch()}
        >
          {record && (
            <PersonInspector
              headingLevel="h3"
              name={personName(record)}
              status={
                record.account
                  ? {
                      label: readableCode(record.account.status),
                      tone: stateTone(record.account.status),
                    }
                  : { label: 'No account', tone: 'neutral' }
              }
              actions={[
                ...(openMessageHref
                  ? [
                      {
                        id: 'message',
                        label: 'Message',
                        icon: 'communication' as const,
                        href: openMessageHref,
                      },
                    ]
                  : []),
                ...(record.email
                  ? [
                      {
                        id: 'email',
                        label: 'Email',
                        icon: 'communication' as const,
                        href: 'mailto:' + record.email,
                      },
                    ]
                  : []),
                ...(openFavorite !== undefined && openPersonId !== ownPersonId
                  ? [
                      {
                        id: 'favorite',
                        label: openFavorite
                          ? 'Remove from favorites'
                          : 'Add to favorites',
                        pressed: openFavorite,
                        onClick: () =>
                          void circles.setFavorite(
                            openPersonId,
                            !openFavorite,
                            refreshPeople,
                          ),
                      },
                    ]
                  : []),
                ...(listFilter
                  ? [
                      {
                        id: 'remove-from-list',
                        label: 'Remove from this list',
                        onClick: () =>
                          void circles.setListMember(
                            listFilter,
                            openPersonId,
                            false,
                            refreshPeople,
                          ),
                      },
                    ]
                  : []),
              ]}
              {...(openTags
                ? {
                    tags: openTags.map((tag) => ({
                      id: tag.id,
                      label: tag.label,
                    })),
                  }
                : {})}
              {...(openTags && canManage && circles.tagsAvailable
                ? {
                    onEditTags: () => setEditingTags((editing) => !editing),
                    ...(editingTags
                      ? {
                          tagEditor: (
                            <TagPicker
                              label="Choose tags"
                              options={tagOptions}
                              query={tagQuery}
                              onQueryChange={setTagQuery}
                              selected={openTags.map((tag) => tag.id)}
                              onChange={changeTags}
                              disabled={circles.command.pending}
                            />
                          ),
                        }
                      : {}),
                  }
                : {})}
              contact={
                record.email ? [{ label: 'Email', value: record.email }] : []
              }
              roles={directoryRow?.roles ?? []}
              profileHref={profileHref}
            />
          )}
          {record && circles.listsAvailable && circles.lists.length > 0 && (
            <Stack gap="compact">
              <EntityPicker
                label="Add to a list"
                options={listOptions}
                query={listQuery}
                onQueryChange={setListQuery}
                selected={[]}
                disabled={circles.command.pending}
                onChange={(ids) => {
                  const listId = ids[0];
                  if (listId)
                    void circles.setListMember(
                      listId,
                      openPersonId,
                      true,
                      refreshPeople,
                    );
                }}
              />
            </Stack>
          )}
          <CirclesCommandNotice circles={circles} />
        </QueryState>
      )}
    </Drawer>
  );

  return (
    <>
      <PeopleDirectoryView
        frameId="main-content"
        width="wide"
        title="People"
        subtitle={
          canManage
            ? `Find people in ${organizationName}, invite staff and manage who can do what, and where.`
            : `Find people in ${organizationName}.`
        }
        actions={
          <>
            {workspace?.organizationId === organizationId ? (
              <SavedViews
                list="people"
                onOpen={(filters) => {
                  setNameDraft('');
                  setSiteDraft(filters['siteId'] ?? '');
                }}
              />
            ) : null}
            {actions}
          </>
        }
        {...(returnToLaunch ? { returnToLaunchHref: returnToLaunch } : {})}
        query={nameDraft}
        onQueryChange={setNameDraft}
        searchLabel="Search"
        searchPlaceholder="Name, local ID, or the full email address of someone you manage."
        rolePresentation="assignments"
        {...(circles.tagsAvailable ? { detailColumns: ['tags'] as const } : {})}
        navigation={navigation}
        navigationSummary={`${organizationName}: ${views.find((view) => view.id === currentView)?.label ?? 'All people'}`}
        onOpenPerson={(row) => openPerson(row.id)}
        {...(openPersonId ? { currentPersonId: openPersonId } : {})}
        overlays={personDrawer}
        paging={{
          ...(cursor ? { onPreviousPage: () => window.history.back() } : {}),
          ...(nextCursor
            ? {
                onNextPage: () => {
                  const next = new URLSearchParams(params);
                  next.set('cursor', nextCursor);
                  setParams(next);
                },
              }
            : {}),
          loading: people.loading,
        }}
        table={{
          label: 'People',
          caption: 'People visible only within the current organization scope.',
          rows,
          state: queryView(people, 'Loading people.'),
          onRetry: () => void people.refetch(),
          empty: (
            <EmptyState
              title="No people found"
              kind="records"
              {...(name && currentView === 'all'
                ? {
                    description:
                      'Someone whose classes have ended is listed with former learners.',
                    actions: (
                      <Button
                        variant="outline"
                        onClick={() => selectView('former')}
                      >
                        Search former learners
                      </Button>
                    ),
                  }
                : {})}
            />
          ),
          ...(canManage
            ? {
                rowActions: [
                  {
                    id: 'assign',
                    label: 'Assign role',
                    allowed: () => true,
                    onClick: (row) => {
                      const person = personById.get(row.id);
                      if (person) startAssignment(person);
                    },
                  },
                  {
                    id: 'sign-out',
                    label: 'Sign out everywhere',
                    allowed: (row) => row.id !== ownPersonId,
                    onClick: (row) =>
                      signOut.start({ personId: row.id, name: row.name }),
                  },
                ],
              }
            : {}),
        }}
        administration={{
          notice:
            'An account, Person, role, operation placement, and Class staffing assignment are separate records. A role does not grant identity access, and an operation placement does not grant Class gradebook authority.',
          filters:
            structure?.multipleSites === false && !siteDraft
              ? []
              : [
                  {
                    id: 'site',
                    label: 'Site',
                    value: siteDraft,
                    anyLabel: 'Any site',
                    options: scopeRecords.data?.site ?? [],
                    onChange: setSiteDraft,
                  },
                ],
          onApplyFilters: filterPeople,
          export: {
            command: exportCommand,
            onExport: () => void exportPeople(),
          },
          ...(canManage
            ? {
                signOut: {
                  ...(signOut.target ? { person: signOut.target.name } : {}),
                  command: signOut.command,
                  onConfirm: signOut.confirm,
                  onCancel: signOut.cancel,
                },
                directoryAddendum: (
                  <ExpiringQualificationsPanel
                    organizationId={organizationId}
                  />
                ),
              }
            : {}),
          roleAssignments: {
            state: queryView(roles, 'Loading role assignments.'),
            rows: roleRows,
            onRetry: () => void roles.refetch(),
          },
          ...(canManage
            ? {
                invitations: {
                  state: queryView(invitations, 'Loading invitations.'),
                  rows: invitationRows,
                  onRetry: () => void invitations.refetch(),
                  incomplete: invitations.data?.complete === false,
                  withdrawal: withdrawalCommand,
                  ...(withdrawingId ? { withdrawingId } : {}),
                  onWithdraw: withdrawInvitation,
                },
                invite: {
                  ...invite,
                  onDraftChange: (next: PeopleInvitationDraft) =>
                    invite.onDraftChange(
                      nextRoleDraft(
                        invite.draft,
                        next,
                        structure,
                        organizationId,
                      ),
                    ),
                  roleOptions: inviteRoleOptions,
                  scopeKindOptions: roleScopeChoices(
                    invite.draft.roleCode,
                    structure,
                  ),
                  scopeControl: (
                    <ScopeSelector
                      id=""
                      disabled={false}
                      required
                      organizationId={organizationId}
                      scopeKind={invite.draft.scopeKind}
                      value={invite.draft.scopeId}
                      onChange={(scopeId) =>
                        invite.onDraftChange({ ...invite.draft, scopeId })
                      }
                    />
                  ),
                  existingPeople: existingPeople.map((person) => ({
                    label: `${person.givenName} ${person.familyName}`,
                    href: `${personRecordHref(organizationId, person.personId)}?section=access`,
                  })),
                  result: invitationResult,
                },
                assignRole: {
                  ...assignRole,
                  onDraftChange: (next: PeopleRoleAssignmentDraft) =>
                    assignRole.onDraftChange(
                      nextRoleDraft(
                        assignRole.draft,
                        next,
                        structure,
                        organizationId,
                      ),
                    ),
                  roleOptions,
                  scopeKindOptions: roleScopeChoices(
                    assignRole.draft.roleCode,
                    structure,
                  ),
                  personControl: (
                    <PersonSelector
                      key={assignTarget?.personId ?? ''}
                      id=""
                      disabled={false}
                      required
                      organizationId={organizationId}
                      {...(assignTarget
                        ? { initialLabel: assignTarget.name }
                        : {})}
                      value={assignRole.draft.personId}
                      onChange={(personId) =>
                        assignRole.onDraftChange({
                          ...assignRole.draft,
                          personId,
                        })
                      }
                    />
                  ),
                  scopeControl: (
                    <ScopeSelector
                      id=""
                      disabled={false}
                      required
                      organizationId={organizationId}
                      scopeKind={assignRole.draft.scopeKind}
                      value={assignRole.draft.scopeId}
                      onChange={(scopeId) =>
                        assignRole.onDraftChange({
                          ...assignRole.draft,
                          scopeId,
                        })
                      }
                    />
                  ),
                },
                panels: (
                  <>
                    <GuardianAuthorityGrant organizationId={organizationId} />
                    <CredentialGrantAdministration
                      organizationId={organizationId}
                    />
                  </>
                ),
                roleInvitationsHref: '/me/role-invitation',
              }
            : {}),
        }}
      />
    </>
  );
}
