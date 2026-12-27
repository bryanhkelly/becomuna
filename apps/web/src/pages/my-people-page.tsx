import {
  Button,
  Drawer,
  EmptyState,
  Notice,
  PersonInspector,
  RailNavigation,
  Stack,
} from '@becomuna/brentwood';
import {
  PeopleDirectoryPage as PeopleDirectoryView,
  type PeopleDirectoryRow,
} from '@becomuna/brentwood/pages';
import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ContactDrawer } from '../components/contact-drawer.js';
import { AddPersonDrawer } from '../components/add-person-drawer.js';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { formatDateTime } from '../lib/format.js';
import { useMyPeople } from '../lib/person-names.js';
import { queryView } from '../lib/page-state.js';
import {
  enrollmentRole,
  personRecordHref,
  readableCode,
} from '../lib/person-record.js';
import { sessionCircles } from '../lib/session-people.js';
import { useSessionPeople } from '../lib/session-people-queries.js';
import type { OrganizationPeopleProps } from '../lib/organization-people.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import {
  accountStatusLabel,
  circlesBesideDirectories,
  circleView,
  contactDraft,
  contactMatches,
  gatherOrganizationPeople,
  gatherPeople,
  messageHref,
  organizationView,
  relationshipLabel,
  viewedOrganization,
  type Circle,
  type CircleKind,
  type Contact,
  type ContactDraft,
  type OrganizationPeople,
  type Person,
  type SharedContacts,
} from '../lib/my-people-presentation.js';

type SharingChoice = {
  classId: string;
  classTitle: string;
  personId: string;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  isSelf: boolean;
  canDecide: boolean;
  shared: boolean;
  sharedBy: string | null;
  decidedAt: string | null;
};

const groupTitles: Record<CircleKind, string> = {
  dependent: 'My children',
  teaching: 'Classes I teach',
  session: 'My sessions',
  class: 'My classes',
  study_group: 'Study groups',
  organization: 'My organizations',
};

const groupOrder: readonly CircleKind[] = [
  'dependent',
  'teaching',
  'session',
  'class',
  'study_group',
  'organization',
];

function describe(connection: Person['connections'][number]) {
  const role = relationshipLabel(connection.person.relationship);
  const context = connection.person.context;
  if (connection.circle.kind === 'dependent')
    return `${role} of ${connection.circle.label}${context ? ` · ${context}` : ''}`;
  if (connection.person.relationship === 'guardian' && context)
    return `${role} of ${context} · ${connection.circle.label}`;
  return `${role} · ${connection.circle.label}`;
}

function sharedContact(shared: SharedContacts) {
  const email = shared.contacts.find((item) => item.kind === 'email')?.value;
  const phone = shared.contacts.find((item) => item.kind === 'phone')?.value;
  return {
    ...(email ? { email } : {}),
    ...(phone ? { phone } : {}),
    ...(shared.sharedBy === 'guardian'
      ? { note: `Shared by their guardian, ${shared.name}` }
      : {}),
  };
}

function rowFor(person: Person): PeopleDirectoryRow {
  const shared = person.connections.find((item) => item.person.shared)?.person
    .shared;
  const canMessage = messageHref(person) !== undefined;
  const roles = [
    ...new Set(
      person.connections.map((item) =>
        relationshipLabel(item.person.relationship),
      ),
    ),
  ];
  const scopes = [
    ...new Set(person.connections.map((item) => item.circle.label)),
  ];
  return {
    id: person.personId,
    name: person.name,
    role: roles.join(', '),
    scope: scopes.join(', '),
    roles: connectionRoles(person),
    contact: shared
      ? sharedContact(shared)
      : canMessage
        ? { note: 'Message in Becomuna' }
        : {},
  };
}

/** Each connection as a role and where it applies, such as "Teacher" in
 * "Theo Minor, Browser facilitated connect". */
function connectionRoles(person: Person) {
  return person.connections.map((item) => ({
    id: `${circleView(item.circle)}:${item.person.relationship}`,
    role: relationshipLabel(item.person.relationship),
    scope: item.person.context
      ? `${item.circle.label}, ${item.person.relationship === 'guardian' ? `for ${item.person.context}` : item.person.context}`
      : item.circle.label,
  }));
}

type OrganizationPerson = {
  personId: string;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  roles: readonly {
    assignmentId: string;
    roleCode: string;
    scopeKind: string;
    state: 'pending' | 'active' | 'scheduled';
  }[];
  enrollmentState: 'enrolled' | 'former' | null;
};

type PlatformAccount = {
  personId: string;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  email: string | null;
  accountStatus: 'pending' | 'active' | 'disabled';
  organizations: readonly { organizationId: string; name: string }[];
};

function organizationRow(
  person: OrganizationPerson,
  organization: { organizationId: string; name: string } | undefined,
  /** Everyone mixes organizations, so each role there names its own. */
  nameOrganization = false,
): PeopleDirectoryRow {
  const enrollment = enrollmentRole(person);
  return {
    id: person.personId,
    name: displayName(person),
    role: [
      ...(enrollment ? [enrollment.role] : []),
      ...person.roles.map((role) => readableCode(role.roleCode)),
    ].join(', '),
    scope: organization?.name ?? '',
    ...(organization
      ? {
          profileHref: personRecordHref(
            organization.organizationId,
            person.personId,
          ),
        }
      : {}),
    roles: [
      ...(enrollment
        ? [{ ...enrollment, scope: organization?.name ?? 'Organization' }]
        : []),
      ...person.roles.map((role) => ({
        id: role.assignmentId,
        role: readableCode(role.roleCode),
        scope:
          role.scopeKind === 'organization'
            ? (organization?.name ?? 'Organization')
            : nameOrganization && organization
              ? `${organization.name}, ${readableCode(role.scopeKind).toLowerCase()}`
              : readableCode(role.scopeKind),
        ...(role.state === 'active'
          ? {}
          : { state: role.state === 'pending' ? 'invited' : role.state }),
      })),
    ],
  };
}

const PLATFORM_VIEW = 'platform';
const CONTACTS_VIEW = 'contacts';

function displayName(person: {
  givenName: string;
  familyName: string;
  preferredName: string | null;
}) {
  return `${person.preferredName ?? person.givenName} ${person.familyName}`;
}

/** The search text once typing pauses, so each keystroke does not become a
 * request (and, for account searches, an audit record). */
function useSettled(value: string, delay = 400) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

/**
 * People for learners, guardians and instructors: the people their classes,
 * study groups and children connect them to. The API decides who appears
 * and which contact details each viewer may see; this page only arranges
 * what came back.
 */
export function MyPeoplePage({
  OrganizationPeople,
}: {
  OrganizationPeople: ComponentType<OrganizationPeopleProps>;
}) {
  const { client, scopeKey, session } = useScopedSdk();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [sharingOpen, setSharingOpen] = useState(false);
  const sharingCommand = useSdkMutation<unknown>();
  const contactCommand = useSdkMutation<unknown>();
  // The contact being added (null) or edited (its id); undefined when closed.
  const [editingContact, setEditingContact] = useState<
    string | null | undefined
  >(undefined);
  const people = useMyPeople();
  const sharing = useSdkQuery(
    `${scopeKey}:me:contact-sharing`,
    async (signal) =>
      unwrap(await client.GET('/api/v1/me/contact-sharing', { signal })),
  );
  const destinations = useSdkQuery(
    `${scopeKey}:me:people:destinations`,
    async (signal) =>
      unwrap(await client.GET('/api/v1/me/people/destinations', { signal })),
  );
  const contacts = useSdkQuery(`${scopeKey}:me:contacts`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/contacts', { signal })),
  );
  const myContacts = (contacts.data?.items ?? []) as readonly Contact[];
  const sessionPeople = useSessionPeople();
  const choosing = params.get('message') === 'new';
  const circles = useMemo(() => {
    const own = (people.data?.circles ?? []) as readonly Circle[];
    const all = [
      ...circlesBesideDirectories(own, destinations.data),
      ...sessionCircles(
        sessionPeople.data?.sessions ?? [],
        new Set(
          own.filter((item) => item.kind === 'teaching').map((item) => item.id),
        ),
      ),
    ];
    if (!choosing) return all;
    // Someone to write to: only people the reader may message.
    return all
      .map((circle) => ({
        ...circle,
        people: circle.people.filter((person) => person.messageClassId),
      }))
      .filter((circle) => circle.people.length);
  }, [people.data, destinations.data, sessionPeople.data, choosing]);
  const choices = (sharing.data?.items ?? []) as readonly SharingChoice[];

  const requestedView = params.get('view') ?? 'all';
  const personalView =
    requestedView === PLATFORM_VIEW ||
    requestedView === CONTACTS_VIEW ||
    requestedView.startsWith('organization:');
  const view =
    choosing &&
    personalView &&
    !circles.some((c) => circleView(c) === requestedView)
      ? 'all'
      : requestedView;
  const openPersonId = params.get('person') ?? undefined;
  const currentCircle = circles.find((circle) => circleView(circle) === view);
  const currentOrganization = viewedOrganization(view, destinations.data);
  const platformView =
    view === PLATFORM_VIEW && destinations.data?.platformAccounts === true;
  const contactsView = view === CONTACTS_VIEW;
  const settledQuery = useSettled(query.trim());
  // Everyone includes the people of each organization the reader may read,
  // invited people too. The platform's own people stay under Organizations.
  const everyoneView =
    !currentCircle && !currentOrganization && !platformView && !contactsView;
  const everyoneQuery = everyoneView ? settledQuery : '';
  const workplaces = choosing
    ? []
    : (destinations.data?.organizations ?? []).filter(
        (organization) => !organization.platform,
      );
  const colleagues = useSdkQuery(
    `${scopeKey}:me:people:everyone:${workplaces.map((item) => item.organizationId).join(',')}:${everyoneQuery}`,
    async (signal) => {
      const reads = await Promise.allSettled(
        workplaces.map(async ({ organizationId: id, name }) => {
          const page = unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/people-view',
              {
                headers: { 'x-becomuna-organization': id },
                signal,
                params: {
                  path: { organizationId: id },
                  query: {
                    limit: 99,
                    ...(everyoneQuery ? { name: everyoneQuery } : {}),
                  },
                },
              },
            ),
          );
          const loaded: OrganizationPeople<OrganizationPerson> = {
            organizationId: id,
            name,
            people: page.items,
          };
          return { loaded, partial: Boolean(page.nextCursor) };
        }),
      );
      return {
        organizations: reads.flatMap((read) =>
          read.status === 'fulfilled' ? [read.value.loaded] : [],
        ),
        // Named so a missing or shortened list is never shown as complete.
        incomplete: reads.flatMap((read, index) =>
          read.status === 'rejected' || read.value.partial
            ? [workplaces[index]?.name ?? '']
            : [],
        ),
      };
    },
  );
  const platformQuery = platformView ? settledQuery : '';
  const platformAccounts = useSdkQuery(
    `${scopeKey}:platform:accounts:${platformQuery}`,
    async (signal) => {
      if (platformQuery.length < 2) return null;
      return unwrap(
        await client.GET('/api/v1/platform/accounts', {
          signal,
          params: { query: { query: platformQuery, limit: 50 } },
        }),
      );
    },
  );
  const accounts = (platformAccounts.data?.items ??
    []) as readonly PlatformAccount[];
  const openAccount = platformView
    ? accounts.find((account) => account.personId === openPersonId)
    : undefined;
  const everyone = useMemo(() => gatherPeople(circles), [circles]);
  const shown = currentCircle ? gatherPeople([currentCircle]) : everyone;
  const needle = query.trim().toLowerCase();
  const rows = shown
    .filter((person) => !needle || person.name.toLowerCase().includes(needle))
    .map(rowFor);
  const colleaguePlaces = gatherOrganizationPeople(
    colleagues.data?.organizations ?? [],
    session?.actor.personId,
  );
  const colleagueRows = new Map(
    [...colleaguePlaces].map(([personId, places]) => {
      const parts = places.map(({ organization, person }) =>
        organizationRow(person, organization, true),
      );
      return [
        personId,
        {
          ...parts[0],
          role: [...new Set(parts.map((part) => part.role))].join(', '),
          scope: parts.map((part) => part.scope).join(', '),
          roles: parts.flatMap((part) => part.roles ?? []),
        } as PeopleDirectoryRow,
      ];
    }),
  );
  // One row per person, whichever way the reader knows them.
  const connected = new Set(everyone.map((person) => person.personId));
  const everyoneRows = [
    ...rows.map((row) => {
      const colleague = colleagueRows.get(row.id);
      return colleague
        ? { ...row, roles: [...(row.roles ?? []), ...(colleague.roles ?? [])] }
        : row;
    }),
    ...[...colleagueRows.values()].filter((row) => !connected.has(row.id)),
  ].sort((left, right) => left.name.localeCompare(right.name));
  const incomplete = colleagues.data?.incomplete ?? [];
  const everyoneCount =
    colleagues.data && !everyoneQuery && !incomplete.length
      ? new Set([...connected, ...colleagueRows.keys()]).size
      : undefined;
  const openPerson =
    platformView || contactsView
      ? undefined
      : everyone.find((person) => person.personId === openPersonId);

  function update(change: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(params);
    change(next);
    setParams(next);
  }
  function selectView(id: string) {
    // A search belongs to the view it was typed in.
    if (id !== view) setQuery('');
    update((next) => {
      if (id === 'all') next.delete('view');
      else next.set('view', id);
      next.delete('person');
    });
  }
  function showPerson(personId: string | undefined) {
    update((next) => {
      if (personId) next.set('person', personId);
      else next.delete('person');
    });
  }

  async function choose(choice: SharingChoice, shared: boolean) {
    const path = { classId: choice.classId, personId: choice.personId };
    await sharingCommand.execute(
      async () =>
        unwrap(
          shared
            ? await client.PUT(
                '/api/v1/me/contact-sharing/{classId}/{personId}',
                { params: { path } },
              )
            : await client.DELETE(
                '/api/v1/me/contact-sharing/{classId}/{personId}',
                { params: { path } },
              ),
        ),
      {
        intent: `contact-sharing:${choice.classId}:${choice.personId}:${shared}`,
        refresh: [sharing.refetch, people.refetch],
      },
    );
  }

  const organizations = destinations.data?.organizations ?? [];
  const destinationGroups = [
    ...(organizations.length > 0
      ? [
          {
            id: 'organizations',
            title: 'Organizations',
            items: organizations.map((organization) => ({
              id: organizationView(organization.organizationId),
              label: organization.name,
            })),
          },
        ]
      : []),
    ...(destinations.data?.platformAccounts
      ? [
          {
            id: 'platform',
            title: 'Platform',
            items: [{ id: PLATFORM_VIEW, label: 'Find an account' }],
          },
        ]
      : []),
  ];
  const [adding, setAdding] = useState(false);
  // Reloads an organization's directory after an invitation from Add.
  const [invited, setInvited] = useState(0);
  const invitable = (destinations.data?.organizations ?? []).filter(
    (organization) => organization.canInvite,
  );

  const sharedCount = choices.filter((choice) => choice.shared).length;
  const groups = [
    {
      id: 'everyday',
      items: [
        {
          id: 'all',
          label: 'Everyone',
          ...(everyoneCount === undefined ? {} : { count: everyoneCount }),
        },
        ...(choosing
          ? []
          : [
              {
                id: CONTACTS_VIEW,
                label: 'My contacts',
                count: myContacts.length,
              },
            ]),
      ],
    },
    ...groupOrder
      .map((kind) => ({
        id: kind,
        title: groupTitles[kind],
        items: circles
          .filter((circle) => circle.kind === kind)
          .map((circle) => ({
            id: circleView(circle),
            label: circle.label,
            count: circle.people.length,
          })),
      }))
      .filter((group) => group.items.length > 0),
    ...(choosing ? [] : destinationGroups),
    ...(!choosing && choices.length > 0
      ? [
          {
            id: 'sharing',
            title: 'Contact sharing',
            items: [],
            empty:
              sharedCount === 0
                ? 'Your contact details are not shared with any class.'
                : `Shared with ${sharedCount} of ${choices.length} ${choices.length === 1 ? 'class' : 'classes'}.`,
            action: (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setSharingOpen(true)}
              >
                Choose what to share
              </Button>
            ),
          },
        ]
      : []),
  ];

  const openPersonMessage = openPerson && messageHref(openPerson);
  const personDrawer = (
    <Drawer
      title="Person summary"
      open={!!openPerson}
      onClose={() => showPerson(undefined)}
    >
      {openPerson && (
        <PersonInspector
          headingLevel="h3"
          name={openPerson.name}
          secondary={openPerson.connections.map(describe).join('; ')}
          actions={[
            ...(openPersonMessage
              ? [
                  {
                    id: 'message',
                    label: 'Message',
                    icon: 'communication' as const,
                    href: openPersonMessage,
                  },
                ]
              : []),
          ]}
          contact={(() => {
            const shared = openPerson.connections.find(
              (item) => item.person.shared,
            )?.person.shared;
            if (!shared) return [];
            return [
              ...shared.contacts.map((item) => ({
                label: item.kind === 'email' ? 'Email' : 'Phone',
                value: item.value,
              })),
              ...(shared.sharedBy === 'guardian'
                ? [{ label: 'Shared by', value: `${shared.name}, guardian` }]
                : []),
            ];
          })()}
          roles={connectionRoles(openPerson)}
        />
      )}
    </Drawer>
  );

  const accountDrawer = (
    <Drawer
      title="Account summary"
      open={!!openAccount}
      onClose={() => showPerson(undefined)}
    >
      {openAccount && (
        <PersonInspector
          headingLevel="h3"
          name={displayName(openAccount)}
          secondary={`Account ${accountStatusLabel(openAccount.accountStatus).toLowerCase()}`}
          contact={[
            ...(openAccount.email
              ? [{ label: 'Email', value: openAccount.email }]
              : []),
            {
              label: 'Account',
              value: accountStatusLabel(openAccount.accountStatus),
            },
          ]}
          roles={openAccount.organizations.map((organization) => ({
            id: organization.organizationId,
            role: 'Organization',
            scope: organization.name,
          }))}
        />
      )}
    </Drawer>
  );

  const contactBeingEdited = editingContact
    ? myContacts.find((contact) => contact.contactId === editingContact)
    : undefined;
  const contactInitial = useMemo(
    () => (contactBeingEdited ? contactDraft(contactBeingEdited) : undefined),
    [contactBeingEdited],
  );
  async function saveContact(draft: ContactDraft, contactId: string) {
    const done = await contactCommand.execute(
      async () =>
        unwrap(
          await client.PUT('/api/v1/me/contacts/{contactId}', {
            params: { path: { contactId } },
            body: {
              name: draft.name,
              email: draft.email || null,
              phone: draft.phone || null,
              organization: draft.organization || null,
              notes: draft.notes || null,
            },
          }),
        ),
      { intent: `contact:${contactId}`, refresh: [contacts.refetch] },
    );
    if (done === undefined) return false;
    setEditingContact(undefined);
    if (!contactsView) selectView(CONTACTS_VIEW);
    return true;
  }
  async function deleteContact() {
    if (!editingContact) return;
    const contactId = editingContact;
    const done = await contactCommand.execute(
      async () =>
        unwrap(
          await client.DELETE('/api/v1/me/contacts/{contactId}', {
            params: { path: { contactId } },
          }),
        ),
      { intent: `contact-delete:${contactId}`, refresh: [contacts.refetch] },
    );
    if (done !== undefined) setEditingContact(undefined);
  }
  const contactDrawer = (
    <ContactDrawer
      open={editingContact !== undefined && editingContact !== null}
      editing={!!contactBeingEdited}
      initial={contactInitial}
      pending={contactCommand.pending}
      error={contactCommand.error}
      onSave={(draft) => {
        if (editingContact) void saveContact(draft, editingContact);
      }}
      onDelete={() => void deleteContact()}
      onClose={() => setEditingContact(undefined)}
    />
  );

  const sharingDrawer = (
    <Drawer
      title="Contact sharing"
      description="Classmates always see each other's names. Share an email and phone with a class and its study groups, and stop at any time."
      open={sharingOpen}
      pending={sharingCommand.pending}
      onClose={() => setSharingOpen(false)}
    >
      <Stack gap="standard">
        <p>
          An adult learner shares their own details. For a learner under 18, a
          guardian shares the guardian&apos;s details instead.
        </p>
        <ul className="workspace-list" aria-label="Classes">
          {choices.map((choice) => {
            const learner = `${choice.preferredName ?? choice.givenName} ${choice.familyName}`;
            const status = choice.shared
              ? `Shared by ${choice.sharedBy ?? 'a guardian'}${choice.decidedAt ? ` on ${formatDateTime(choice.decidedAt)}` : ''}`
              : 'Not shared';
            const canStop =
              choice.shared && (choice.canDecide || choice.isSelf);
            return (
              <li key={`${choice.classId}:${choice.personId}`}>
                <strong>{choice.classTitle}</strong>
                {!choice.isSelf && <span>For {learner}</span>}
                <span>{status}</span>
                {choice.canDecide && !choice.shared && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={sharingCommand.pending}
                    onClick={() => void choose(choice, true)}
                  >
                    {choice.isSelf
                      ? `Share my email and phone with ${choice.classTitle}`
                      : `Share my email and phone for ${learner} with ${choice.classTitle}`}
                  </Button>
                )}
                {canStop && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={sharingCommand.pending}
                    onClick={() => void choose(choice, false)}
                  >
                    {`Stop sharing with ${choice.classTitle}`}
                  </Button>
                )}
                {!choice.canDecide && !choice.shared && (
                  <span>
                    {choice.isSelf
                      ? 'Your guardian decides what is shared for you.'
                      : `${learner} decides for themselves.`}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {sharingCommand.error != null && (
          <Notice tone="danger">
            {`Your choice was not saved. ${requestErrorMessage(sharingCommand.error, 'The change could not be saved.')}`}
          </Notice>
        )}
        {sharingCommand.accepted && sharingCommand.refreshError != null && (
          <Notice tone="attention">
            Saved. This page could not refresh; reload it to see the change.
          </Notice>
        )}
      </Stack>
    </Drawer>
  );

  const viewLabel = contactsView
    ? 'My contacts'
    : platformView
      ? 'Find an account'
      : (currentCircle?.label ?? 'Everyone');
  const accountRows: PeopleDirectoryRow[] = accounts.map((account) => ({
    id: account.personId,
    name: displayName(account),
    role: accountStatusLabel(account.accountStatus),
    scope:
      account.organizations.map((item) => item.name).join(', ') ||
      'No organization',
    roles: [
      {
        id: 'account',
        role: `Account ${accountStatusLabel(account.accountStatus).toLowerCase()}`,
        scope:
          account.organizations.map((item) => item.name).join(', ') ||
          'No organization',
      },
    ],
    contact: account.email ? { email: account.email } : {},
  }));
  const contactRows: PeopleDirectoryRow[] = myContacts
    .filter((contact) => contactMatches(contact, needle))
    .map((contact) => ({
      id: contact.contactId,
      name: contact.name,
      role: 'My contact',
      scope: contact.organization ?? '',
      roles: [
        {
          id: 'contact',
          role: 'My contact',
          scope: contact.organization ?? 'Only you see this contact',
        },
      ],
      contact: {
        ...(contact.email ? { email: contact.email } : {}),
        ...(contact.phone ? { phone: contact.phone } : {}),
      },
    }));
  const contactsTable = {
    label: 'My contacts',
    caption: 'Contacts you keep for yourself. Only you see them.',
    rows: contactRows,
    state: queryView(contacts, 'Loading your contacts.'),
    onRetry: () => void contacts.refetch(),
    empty: needle ? (
      <EmptyState title="No contact matches" kind="matches" />
    ) : (
      <EmptyState
        title="No contacts yet"
        description="Keep anyone you work with here, with Add. Only you see them."
        kind="first-use"
      />
    ),
  };
  const table = contactsView
    ? contactsTable
    : platformView
      ? {
          label: 'Accounts',
          caption:
            'Accounts anywhere on the platform. Every search is recorded in the audit history.',
          rows: accountRows,
          state:
            platformQuery.length < 2
              ? ({ kind: 'ready' } as const)
              : queryView(platformAccounts, 'Finding accounts.'),
          onRetry: () => void platformAccounts.refetch(),
          empty:
            platformQuery.length < 2 ? (
              <EmptyState
                title="Find an account"
                description="Type at least two letters of a name or email. Accounts are never listed all at once, and each search is recorded."
                kind="first-use"
              />
            ) : (
              <EmptyState title="No account matches" kind="matches" />
            ),
        }
      : {
          label: 'People',
          caption: currentCircle
            ? `People in ${currentCircle.label}.`
            : choosing
              ? 'People you can send a private message to.'
              : `Everyone in your organizations, classes, study groups and family.${
                  incomplete.length
                    ? ` Some people in ${incomplete.join(', ')} are not shown here; search by name or choose it under Organizations.`
                    : ''
                }${
                  sessionPeople.error != null ||
                  sessionPeople.data?.complete === false
                    ? ' Some people in your sessions may be missing.'
                    : ''
                }`,
          rows: everyoneView ? everyoneRows : rows,
          state:
            everyoneView && !everyoneRows.length && !people.error
              ? queryView(
                  {
                    loading:
                      people.loading ||
                      destinations.loading ||
                      colleagues.loading,
                    error: destinations.error,
                    data: people.data && destinations.data && colleagues.data,
                  },
                  'Loading people.',
                )
              : queryView(people, 'Loading people.'),
          onRetry: () => {
            void people.refetch();
            void destinations.refetch();
            void colleagues.refetch();
            void sessionPeople.refetch();
          },
          empty: needle ? (
            <EmptyState title="No one matches that name" kind="matches" />
          ) : (
            <EmptyState
              title={choosing ? 'No one to message yet' : 'No people yet'}
              description={
                choosing
                  ? 'You can write to people once they share a class with you, or with a child in your care.'
                  : organizations.length > 0
                    ? 'People appear here when they join your organizations, or when you join a class, teach one, or care for a learner.'
                    : 'People appear here when you join a class, teach one, care for a learner, or work with others in an organization.'
              }
              kind="first-use"
            />
          ),
        };
  const addButton = (
    <Button
      onClick={() => {
        contactCommand.reset();
        setAdding(true);
      }}
    >
      Add a person
    </Button>
  );
  const addDrawer = (
    <AddPersonDrawer
      open={adding}
      organizations={invitable}
      contactPending={contactCommand.pending}
      contactError={contactCommand.error}
      onSaveContact={saveContact}
      onInvited={() => {
        setInvited((count) => count + 1);
        void colleagues.refetch();
      }}
      onClose={() => setAdding(false)}
    />
  );
  // One People page: choosing an organization shows its directory, with the
  // invitations and access tools the reader may use there.
  if (currentOrganization)
    return (
      <>
        <OrganizationPeople
          key={`${currentOrganization.organizationId}:${invited}`}
          organizationId={currentOrganization.organizationId}
          organizationName={currentOrganization.name}
          actions={addButton}
          placeGroups={[
            { id: 'people', items: [{ id: 'everyone', label: 'Everyone' }] },
            ...destinationGroups
              .map((group) => ({
                ...group,
                items: group.items.filter((item) => item.id !== view),
              }))
              .filter((group) => group.items.length > 0),
          ]}
          onSelectPlace={(id) => {
            const next = new URLSearchParams();
            if (id !== 'everyone') next.set('view', id);
            setQuery('');
            setParams(next);
          }}
        />
        {addDrawer}
      </>
    );
  return (
    <PeopleDirectoryView
      frameId="main-content"
      width="wide"
      title="People"
      subtitle={
        choosing
          ? 'Choose who to message.'
          : 'Everyone you work with: your classes, study groups and family, and the organizations you belong to.'
      }
      actions={
        choosing ? (
          <Button
            variant="secondary"
            onClick={() => void navigate('/messages')}
          >
            Cancel
          </Button>
        ) : (
          addButton
        )
      }
      query={query}
      onQueryChange={setQuery}
      searchLabel="Search"
      searchPlaceholder={
        platformView || contactsView ? 'Name or email' : 'Name'
      }
      rolePresentation="assignments"
      detailColumns={['contact']}
      navigation={
        <RailNavigation
          label="People views"
          current={currentCircle || platformView || contactsView ? view : 'all'}
          onSelect={selectView}
          groups={groups}
        />
      }
      navigationSummary={viewLabel}
      onOpenPerson={(row: PeopleDirectoryRow) => {
        const chosen = choosing
          ? everyone.find((person) => person.personId === row.id)
          : undefined;
        const chosenHref = chosen && messageHref(chosen);
        if (chosenHref) void navigate(chosenHref);
        else if (contactsView) setEditingContact(row.id);
        // Someone known only through an organization has a record there.
        else if (everyoneView && !connected.has(row.id)) {
          if (row.profileHref) void navigate(row.profileHref);
        } else showPerson(row.id);
      }}
      {...(openPerson ? { currentPersonId: openPerson.personId } : {})}
      {...(openAccount ? { currentPersonId: openAccount.personId } : {})}
      overlays={
        <>
          {personDrawer}
          {accountDrawer}
          {contactDrawer}
          {addDrawer}
          {sharingDrawer}
        </>
      }
      table={table}
    />
  );
}
