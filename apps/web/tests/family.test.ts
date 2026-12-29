import assert from 'node:assert/strict';
import test from 'node:test';
import {
  authorityPurposes,
  authorityState,
  childClasses,
  chooseChild,
  familyChildren,
  familyPath,
  holdsAuthority,
  mayReadChildMessages,
} from '../src/lib/family.js';
import { notificationDestination } from '../src/lib/notification-presentation.js';
import { recordPath } from '../src/lib/record-routes.js';

const mila = { personId: 'mila', name: 'Mila Harbor' };
const theo = { personId: 'theo', name: 'Theo Minor' };

void test('a child linked by several relationships is listed once', () => {
  const link = { personId: 'mila', givenName: 'Mila', familyName: 'Harbor' };
  assert.deepEqual(familyChildren([link, link]), [mila]);
});

void test('a child is addressed by id, and the overview needs no section', () => {
  assert.equal(familyPath(), '/family');
  assert.equal(familyPath('mila'), '/family?learnerId=mila');
  assert.equal(familyPath('mila', 'overview'), '/family?learnerId=mila');
  assert.equal(
    familyPath('mila', 'attendance'),
    '/family?learnerId=mila&section=attendance',
  );
});

void test('an address that names no child implies one only when it is certain', () => {
  const none = { learnerId: null } as const;
  assert.deepEqual(chooseChild([mila], { ...none, section: 'overview' }), {
    kind: 'directory',
  });
  assert.deepEqual(chooseChild([mila], { ...none, section: 'health' }), {
    kind: 'child',
    child: mila,
    implied: true,
  });
  assert.deepEqual(chooseChild([mila, theo], { ...none, section: 'health' }), {
    kind: 'directory',
  });
  assert.deepEqual(
    chooseChild([mila, theo], { ...none, section: 'health' }, 'theo'),
    { kind: 'child', child: theo, implied: true },
  );
});

void test('a learner who is not the account\u2019s child is never shown', () => {
  assert.deepEqual(
    chooseChild([mila], { learnerId: 'someone', section: 'attendance' }),
    { kind: 'unavailable' },
  );
});

void test('a child\u2019s classes exclude other children and keep earlier ones apart', () => {
  assert.deepEqual(
    childClasses(
      'mila',
      [
        { classId: 'a', classTitle: 'Robotics', personId: 'mila' },
        { classId: 'b', classTitle: 'Chess', personId: 'theo' },
      ],
      [
        { classId: 'a', enrollmentId: 'e1' },
        { classId: 'c', enrollmentId: 'e1' },
        { classId: 'd', enrollmentId: 'e2' },
      ],
      [
        { enrollmentId: 'e1', personId: 'mila', deploymentName: 'Autumn' },
        { enrollmentId: 'e2', personId: 'theo', deploymentName: 'Autumn' },
      ],
    ),
    [
      { classId: 'a', title: 'Robotics', current: true },
      { classId: 'c', title: 'Class in Autumn', current: false },
    ],
  );
});

void test('an authority counts only for its child, its purpose and its dates', () => {
  const now = Date.parse('2026-12-27T00:00:00Z');
  const current = {
    authorityId: 'x',
    personId: 'mila',
    scope: { enrollment: true, health: false },
    verifiedBy: 'registrar',
    validFrom: '2026-01-01T00:00:00Z',
    validTo: null,
  };
  assert.equal(holdsAuthority([current], 'mila', 'enrollment', now), true);
  assert.equal(holdsAuthority([current], 'mila', 'health', now), false);
  assert.equal(holdsAuthority([current], 'theo', 'enrollment', now), false);
  const ended = { ...current, validTo: '2026-12-26T00:00:00Z' };
  assert.equal(authorityState(ended, now), 'expired');
  assert.equal(holdsAuthority([ended], 'mila', 'enrollment', now), false);
  const later = { ...current, validFrom: '2027-01-01T00:00:00Z' };
  assert.equal(authorityState(later, now), 'scheduled');
  assert.equal(holdsAuthority([later], 'mila', 'enrollment', now), false);
  assert.equal(authorityPurposes(current.scope), 'Enrollment and requests');
});

void test('study group notices open the group, or the permission a guardian gives', () => {
  const group = { classId: 'c', groupId: 'g' };
  const opens = (subject: Parameters<typeof notificationDestination>[0]) =>
    notificationDestination(subject, { family: false });
  assert.equal(
    opens({ type: 'study_group_invited', ...group, needsPermission: true }),
    '/learning/classes/c?view=study-groups',
  );
  assert.equal(
    opens({
      type: 'study_group_permission_requested',
      ...group,
      learnerId: 'mila',
    }),
    '/family/classes/c/study-groups?learnerId=mila',
  );
  const session = {
    type: 'calendar_change',
    change: 'scheduled',
    context: 'study_group',
    eventId: 'e',
    classId: 'c',
    startsAt: '2027-01-04T15:00:00Z',
  } as const;
  assert.equal(
    opens({ ...session, family: false }),
    '/learning/classes/c?view=study-groups',
  );
  assert.equal(opens({ ...session, family: true }), '/family');
});

void test('family notifications open the part of the child\u2019s page they are about', () => {
  assert.equal(
    notificationDestination(
      { type: 'attendance_absence_recorded' } as Parameters<
        typeof notificationDestination
      >[0],
      { family: true },
    ),
    '/family?section=attendance',
  );
  assert.equal(
    recordPath({
      kind: 'class',
      classId: 'c',
      view: { as: 'family-grades', learnerId: 'mila' },
    }),
    '/family/classes/c/grades?learnerId=mila',
  );
});

void test("a child's messages need a current authority over their learning", () => {
  const now = Date.parse('2026-12-29T12:00:00Z');
  const authority = (
    scope: Record<string, unknown>,
    validTo: string | null = null,
  ) => ({
    authorityId: 'a',
    personId: 'mila',
    scope,
    verifiedBy: 'registrar',
    validFrom: null,
    validTo,
  });
  assert.equal(
    mayReadChildMessages([authority({ learning: true })], 'mila', now),
    true,
  );
  assert.equal(
    mayReadChildMessages([authority({ custody: true })], 'theo', now),
    false,
  );
  assert.equal(
    mayReadChildMessages([authority({ purchase: true })], 'mila', now),
    false,
  );
  assert.equal(
    mayReadChildMessages(
      [authority({ learning: true }, '2026-12-28T00:00:00Z')],
      'mila',
      now,
    ),
    false,
  );
});
