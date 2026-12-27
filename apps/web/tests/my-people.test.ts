import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accountStatusLabel,
  addPersonErrors,
  addPersonContact,
  circlesBesideDirectories,
  emptyAddPersonDraft,
  invitationScopeKinds,
  SAVE_TO_CONTACTS,
  contactDraftErrors,
  contactMatches,
  emptyContactDraft,
  gatherOrganizationPeople,
  gatherPeople,
  organizationView,
  relationshipLabel,
  viewedOrganization,
} from '../src/lib/my-people-presentation.js';

const person = (personId: string, relationship: string) => ({
  personId,
  givenName: 'Grace',
  familyName: 'Teacher',
  preferredName: null,
  relationship,
  context: null,
  messageClassId: null,
  shared: null,
});

void test('relationship codes read as words', () => {
  assert.equal(relationshipLabel('study_group_member'), 'Study group member');
  assert.equal(relationshipLabel('teacher'), 'Teacher');
  assert.equal(relationshipLabel('teaching_assistant'), 'Teaching assistant');
});

void test('a person in several circles is one person with each connection', () => {
  const circles = [
    {
      kind: 'class' as const,
      id: 'a',
      label: 'Writing',
      people: [person('grace', 'teacher')],
    },
    {
      kind: 'class' as const,
      id: 'b',
      label: 'Reading',
      people: [person('grace', 'teacher'), person('theo', 'classmate')],
    },
  ];
  const people = gatherPeople(circles);
  assert.deepEqual(
    people.map((item) => [
      item.personId,
      item.name,
      item.connections.map((connection) => connection.circle.label),
    ]),
    [
      ['grace', 'Grace Teacher', ['Writing', 'Reading']],
      ['theo', 'Grace Teacher', ['Reading']],
    ],
  );
});

const destinations = {
  organizations: [
    {
      organizationId: 'school',
      name: 'Harbor School',
      platform: false,
      canInvite: false,
    },
    {
      organizationId: 'platform',
      name: 'Becomuna Platform',
      platform: true,
      canInvite: true,
    },
  ],
  platformAccounts: true,
};

void test('Add saves a contact with only a name', () => {
  const draft = { ...emptyAddPersonDraft, givenName: ' Ada ' };
  assert.deepEqual(addPersonErrors(draft), {});
  assert.equal(addPersonContact(draft).name, 'Ada');
  assert.equal(
    addPersonContact({ ...draft, familyName: 'Lovelace' }).name,
    'Ada Lovelace',
  );
  assert.deepEqual(addPersonErrors(emptyAddPersonDraft), {
    givenName: 'Enter a name.',
  });
  assert.equal(
    addPersonErrors({ ...draft, phone: 'call me' }).phone,
    'Use digits, spaces and + ( ) . - only.',
  );
});

void test('Add invites into an organization with names, email and a role', () => {
  const draft = {
    ...emptyAddPersonDraft,
    saveTo: 'platform',
    scopeId: 'platform',
    givenName: 'Ada',
  };
  assert.notEqual(draft.saveTo, SAVE_TO_CONTACTS);
  assert.deepEqual(Object.keys(addPersonErrors(draft)).sort(), [
    'email',
    'familyName',
    'roleCode',
  ]);
  assert.deepEqual(
    addPersonErrors({
      ...draft,
      familyName: 'Lovelace',
      email: 'ada@example.org',
      roleCode: 'registrar',
    }),
    {},
  );
});

void test('an organization view shows only an organization the reader may read', () => {
  assert.equal(
    viewedOrganization(organizationView('school'), destinations)?.name,
    'Harbor School',
  );
  assert.equal(
    viewedOrganization(organizationView('elsewhere'), destinations),
    undefined,
  );
  assert.equal(viewedOrganization('all', destinations), undefined);
});

void test('account states read as words', () => {
  assert.equal(accountStatusLabel('pending'), 'Invited');
  assert.equal(accountStatusLabel('disabled'), 'Disabled');
});

void test('a contact needs a name, and a valid email and phone when given', () => {
  assert.deepEqual(Object.keys(contactDraftErrors(emptyContactDraft)), [
    'name',
  ]);
  assert.deepEqual(
    contactDraftErrors({
      ...emptyContactDraft,
      name: 'Sam',
      email: 'sam',
      phone: 'call me',
    }),
    {
      email: 'Enter an email address such as name@example.org.',
      phone: 'Use digits, spaces and + ( ) . - only.',
    },
  );
  assert.deepEqual(
    contactDraftErrors({
      ...emptyContactDraft,
      name: 'Sam',
      email: 'sam@example.org',
      phone: '+1 (510) 555-0100',
    }),
    {},
  );
});

void test('contacts match by name, email or organization', () => {
  const contact = {
    contactId: 'c',
    name: 'Sam Tutor',
    email: 'sam@example.org',
    phone: null,
    organization: 'Harbor library',
    notes: null,
    updatedAt: '2026-12-20T00:00:00.000Z',
  };
  assert.equal(contactMatches(contact, ''), true);
  assert.equal(contactMatches(contact, 'tutor'), true);
  assert.equal(contactMatches(contact, 'example'), true);
  assert.equal(contactMatches(contact, 'library'), true);
  assert.equal(contactMatches(contact, 'ada'), false);
});

void test('A role is offered only where the database lets it apply', () => {
  const kinds = ['organization', 'operation', 'site', 'network', 'class'];
  assert.deepEqual(invitationScopeKinds('teacher', kinds), [
    'operation',
    'site',
    'class',
  ]);
  assert.deepEqual(invitationScopeKinds('site_leader', kinds), ['site']);
  assert.deepEqual(invitationScopeKinds('partner_administrator', kinds), [
    'organization',
  ]);
  assert.deepEqual(invitationScopeKinds('', kinds), kinds);
  const teacher = {
    ...emptyAddPersonDraft,
    saveTo: 'platform',
    givenName: 'Kelly',
    familyName: 'Cannon',
    email: 'kelly@example.org',
    roleCode: 'teacher',
  };
  // A teacher across the whole organization is refused by staff_role, so the
  // form refuses it before sending.
  assert.deepEqual(
    addPersonErrors({
      ...teacher,
      scopeKind: 'organization',
      scopeId: 'platform',
    }),
    { scopeKind: 'This role cannot apply there. Choose another place.' },
  );
  assert.deepEqual(
    addPersonErrors({ ...teacher, scopeKind: 'site', scopeId: 'site-1' }),
    {},
  );
});

void test('organization people are one entry each, without the reader', () => {
  const people = gatherOrganizationPeople(
    [
      {
        organizationId: 'a',
        name: 'Harbor School',
        people: [{ personId: 'me' }, { personId: 'cy' }],
      },
      {
        organizationId: 'b',
        name: 'Hill School',
        people: [{ personId: 'cy' }],
      },
    ],
    'me',
  );
  assert.deepEqual([...people.keys()], ['cy']);
  assert.deepEqual(
    people.get('cy')?.map((place) => place.organization.name),
    ['Harbor School', 'Hill School'],
  );
});

void test('a readable directory stands for its staff circle', () => {
  const circles = [
    { kind: 'teaching' as const, id: 'class' },
    { kind: 'organization' as const, id: 'school' },
    { kind: 'organization' as const, id: 'other' },
  ];
  assert.deepEqual(
    circlesBesideDirectories(circles, destinations).map((item) => item.id),
    ['class', 'other'],
  );
  assert.equal(circlesBesideDirectories(circles, undefined).length, 3);
  assert.equal(relationshipLabel('site_leader'), 'Site leader');
});
