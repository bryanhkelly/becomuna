import {
  Button,
  Drawer,
  EmptyState,
  Notice,
  PeopleDirectoryPage as PeopleDirectoryView,
  PersonInspector,
  RailNavigation,
  Stack,
  type PeopleDirectoryRow,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { formatDateTime } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import {
  circleView,
  gatherPeople,
  relationshipLabel,
  type Circle,
  type CircleKind,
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
  class: 'My classes',
  study_group: 'Study groups',
};

const groupOrder: readonly CircleKind[] = [
  'dependent',
  'teaching',
  'class',
  'study_group',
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
  const canMessage = person.connections.some(
    (item) => item.person.messageClassId,
  );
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

/**
 * People for learners, guardians and instructors: the people their classes,
 * study groups and children connect them to. The API decides who appears
 * and which contact details each viewer may see; this page only arranges
 * what came back.
 */
export function MyPeoplePage() {
  const { client, scopeKey } = useScopedSdk();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [sharingOpen, setSharingOpen] = useState(false);
  const sharingCommand = useSdkMutation<unknown>();
  const people = useSdkQuery(`${scopeKey}:me:people`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/people', { signal })),
  );
  const sharing = useSdkQuery(
    `${scopeKey}:me:contact-sharing`,
    async (signal) =>
      unwrap(await client.GET('/api/v1/me/contact-sharing', { signal })),
  );
  const circles = useMemo(
    () => (people.data?.circles ?? []) as readonly Circle[],
    [people.data],
  );
  const choices = (sharing.data?.items ?? []) as readonly SharingChoice[];

  const view = params.get('view') ?? 'all';
  const openPersonId = params.get('person') ?? undefined;
  const currentCircle = circles.find((circle) => circleView(circle) === view);
  const everyone = useMemo(() => gatherPeople(circles), [circles]);
  const shown = currentCircle ? gatherPeople([currentCircle]) : everyone;
  const needle = query.trim().toLowerCase();
  const rows = shown
    .filter((person) => !needle || person.name.toLowerCase().includes(needle))
    .map(rowFor);
  const openPerson = everyone.find(
    (person) => person.personId === openPersonId,
  );

  function update(change: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(params);
    change(next);
    setParams(next);
  }
  function selectView(id: string) {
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

  const sharedCount = choices.filter((choice) => choice.shared).length;
  const groups = [
    {
      id: 'everyday',
      items: [{ id: 'all', label: 'Everyone', count: everyone.length }],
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
    ...(choices.length > 0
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
            ...[
              ...new Set(
                openPerson.connections.flatMap((item) =>
                  item.person.messageClassId
                    ? [item.person.messageClassId]
                    : [],
                ),
              ),
            ]
              .slice(0, 1)
              .map((classId) => ({
                id: 'message',
                label: 'Message',
                icon: 'communication' as const,
                href: `/messages?classId=${encodeURIComponent(classId)}`,
              })),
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

  const viewLabel = currentCircle?.label ?? 'Everyone';
  return (
    <PeopleDirectoryView
      frameId="main-content"
      width="wide"
      title="People"
      subtitle="The people your classes, study groups and family connect you with."
      query={query}
      onQueryChange={setQuery}
      searchLabel="Search"
      searchPlaceholder="Name"
      rolePresentation="assignments"
      detailColumns={['contact']}
      navigation={
        <RailNavigation
          label="People views"
          current={currentCircle ? view : 'all'}
          onSelect={selectView}
          groups={groups}
        />
      }
      navigationSummary={viewLabel}
      onOpenPerson={(row) => showPerson(row.id)}
      {...(openPerson ? { currentPersonId: openPerson.personId } : {})}
      overlays={
        <>
          {personDrawer}
          {sharingDrawer}
        </>
      }
      table={{
        label: 'People',
        caption: currentCircle
          ? `People in ${currentCircle.label}.`
          : 'Everyone your classes, study groups and family connect you with.',
        rows,
        state: queryView(people, 'Loading people.'),
        onRetry: () => void people.refetch(),
        empty: needle ? (
          <EmptyState title="No one matches that name" kind="matches" />
        ) : (
          <EmptyState
            title="No people yet"
            description="People appear here when you join a class, teach one, or care for a learner."
            kind="first-use"
          />
        ),
      }}
    />
  );
}
