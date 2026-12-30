import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hasStaffEnrollmentFilter,
  matchingStaffEnrollments,
  namedEnrollments,
  readsSiteEnrollments,
} from '../src/lib/enrollment-rows.js';

const placement = {
  enrollmentId: 'enrollment-id',
  deploymentId: 'deployment-id',
  classEnrollmentId: 'class-enrollment-id',
  classId: 'class-id',
  state: 'active',
  creditMode: 'noncredit',
};
const program = {
  enrollmentId: 'enrollment-id',
  givenName: 'Mila',
  familyName: 'Harbor',
  deploymentName: 'After-school makers',
};

void test('an enrollment is named by its learner, class and program', () => {
  assert.deepEqual(
    namedEnrollments(
      [placement],
      [program],
      [{ classId: 'class-id', classTitle: 'Family robotics' }],
    ),
    [
      {
        id: 'class-enrollment-id',
        learner: 'Mila Harbor',
        classId: 'class-id',
        className: 'Family robotics',
        deploymentId: 'deployment-id',
        programName: 'After-school makers',
        state: 'Active',
        mode: 'Not for credit',
      },
    ],
  );
});

void test('a class that is no longer current is named by its program', () => {
  const [row] = namedEnrollments([placement], [program], []);
  assert.equal(row?.className, 'Class in After-school makers');
});

void test('an id is never shown in place of a missing name', () => {
  const [row] = namedEnrollments([placement], [], []);
  for (const text of [row?.learner, row?.className, row?.programName])
    assert.doesNotMatch(text ?? '', /-id$/);
});

void test('staff list the workspace, and everyone else their own', () => {
  const session = (
    capabilities: string[],
    represented = 'me',
    organizationId: string | null = 'school',
  ) => ({
    actor: { personId: 'me' },
    context: {
      grantKind: represented === 'me' ? 'self' : 'guardian',
      representedPersonId: represented,
    },
    workspace: { capabilities, organizationId },
  });
  const enrolls = session(['write_enrollment']);
  const manages = session(['manage_organization']);
  const reads = session(['read_directory']);
  const represents = session(['write_enrollment'], 'child');
  assert.equal(readsSiteEnrollments(enrolls), true);
  assert.equal(readsSiteEnrollments(manages), true);
  assert.equal(
    readsSiteEnrollments(session(['write_enrollment'], 'me', null)),
    false,
  );
  assert.equal(readsSiteEnrollments(reads), false);
  assert.equal(readsSiteEnrollments(represents), false);
});

void test('staff handoffs filter by identity and intersect class and program selections', () => {
  const rows = [
    {
      personId: 'learner-1',
      classId: 'class-1',
      deploymentId: 'program-1',
      learnerName: 'Alex Kim',
    },
    {
      personId: 'learner-2',
      classId: 'class-1',
      deploymentId: 'program-1',
      learnerName: 'Alex Kim',
    },
    {
      personId: 'learner-1',
      classId: 'class-2',
      deploymentId: 'program-2',
      learnerName: 'Alex Kim',
    },
  ];
  assert.equal(hasStaffEnrollmentFilter({}), false);
  assert.equal(hasStaffEnrollmentFilter({ personId: '' }), false);
  assert.equal(hasStaffEnrollmentFilter({ deploymentId: 'program-1' }), true);
  assert.deepEqual(matchingStaffEnrollments(rows, {}), rows);
  assert.deepEqual(matchingStaffEnrollments(rows, { personId: 'learner-1' }), [
    rows[0],
    rows[2],
  ]);
  assert.deepEqual(
    matchingStaffEnrollments(rows, {
      personId: 'learner-1',
      classId: 'class-1',
      deploymentId: 'program-1',
    }),
    [rows[0]],
  );
  assert.deepEqual(
    matchingStaffEnrollments(rows, {
      personId: 'learner-1',
      classId: 'class-1',
      deploymentId: 'program-2',
    }),
    [],
  );
  assert.deepEqual(matchingStaffEnrollments(rows, { personId: 'unknown' }), []);
});
