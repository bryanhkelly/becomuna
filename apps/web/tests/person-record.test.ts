import assert from 'node:assert/strict';
import test from 'node:test';
import {
  authorityAreas,
  personRecordHref,
  personRecordTabs,
  personRoleSummary,
  personStatus,
  type PersonRecord,
} from '../src/lib/person-record.js';
import { personRecordLinks } from '../src/lib/person-record-links.js';

const instant = '2026-12-01T00:00:00.000Z';

function record(overrides: Partial<PersonRecord> = {}): PersonRecord {
  return {
    personId: 'person-1',
    organizationId: 'org-1',
    givenName: 'Ada',
    familyName: 'Lovelace',
    preferredName: null,
    status: 'active',
    createdAt: instant,
    canManage: true,
    email: 'ada@example.test',
    account: { accountId: 'account-1', status: 'active', disabledAt: null },
    roles: [],
    guardians: [],
    dependents: [],
    operationStaff: [],
    classStaff: [],
    programEnrollments: [],
    classEnrollments: [],
    academicRecords: [],
    operationProfiles: [],
    activity: [],
    ...overrides,
  };
}

function role(
  roleCode: string,
  state: PersonRecord['roles'][number]['state'] = 'active',
) {
  return {
    assignmentId: `${roleCode}-${state}`,
    roleCode,
    scopeKind: 'organization',
    scopeId: 'org-1',
    state,
    createdAt: instant,
    validFrom: state === 'pending' ? null : instant,
    validTo: null,
    revokedAt: state === 'revoked' ? instant : null,
  };
}

void test('one person with several roles shows every applicable section once', () => {
  const person = record({
    roles: [role('teacher'), role('learner'), role('guardian', 'pending')],
  });
  assert.deepEqual(personRecordTabs(person), [
    'access',
    'teaching',
    'learning',
    'relationships',
    'activity',
  ]);
  assert.equal(personRoleSummary(person), 'Teacher, learner, guardian');
});

void test('revoked roles do not open teaching or learning sections', () => {
  const person = record({
    roles: [role('teacher', 'revoked'), role('learner', 'revoked')],
  });
  assert.deepEqual(personRecordTabs(person), [
    'access',
    'relationships',
    'activity',
  ]);
  assert.equal(
    personRoleSummary(person),
    'No current role in this organization',
  );
  assert.deepEqual(personStatus(person), {
    label: 'No current role',
    tone: 'neutral',
  });
});

void test('existing records keep a section open after the role ends', () => {
  const person = record({
    classEnrollments: [
      {
        classEnrollmentId: 'placement-1',
        enrollmentId: 'enrollment-1',
        classId: 'class-1',
        classTitle: 'Algebra',
        classState: 'active',
        deliveryMode: 'in_person',
        classStartsAt: null,
        classEndsAt: null,
        deploymentId: 'deployment-1',
        operationId: 'operation-1',
        state: 'completed',
        creditMode: 'credit',
        createdAt: instant,
        startsAt: instant,
        endsAt: null,
      },
    ],
  });
  assert.ok(personRecordTabs(person).includes('learning'));
});

void test('status distinguishes invited, disabled and active people', () => {
  assert.equal(
    personStatus(record({ roles: [role('learner', 'pending')] })).label,
    'Invited',
  );
  assert.equal(
    personStatus(
      record({
        roles: [role('learner')],
        account: { accountId: 'a', status: 'disabled', disabledAt: instant },
      }),
    ).label,
    'Access disabled',
  );
  assert.equal(
    personStatus(record({ roles: [role('teacher')] })).tone,
    'success',
  );
});

void test('guardian authority areas are named in plain language', () => {
  assert.equal(
    authorityAreas({ learning: true, gradebook: true, health: false }),
    'Learning progress, Grades',
  );
  assert.equal(authorityAreas({}), 'No areas');
});

void test('rosters open the person record only for directory readers', () => {
  assert.equal(
    personRecordHref('org 1', 'person/1'),
    '/organizations/org%201/people/person%2F1',
  );
  assert.deepEqual(
    personRecordLinks({ personId: 'person-1', organizationId: 'org-1' })[0],
    { href: '/organizations/org-1/people/person-1', label: 'Person record' },
  );
  assert.equal(
    personRecordLinks({ personId: 'person-1' }).some(
      (link) => link.label === 'Person record',
    ),
    false,
  );
});
