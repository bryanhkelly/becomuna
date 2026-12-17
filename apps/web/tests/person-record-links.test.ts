import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classOccurrenceLink,
  classRosterRecordLinks,
  deploymentRecordLink,
  matchingLearner,
  personRecordLinks,
  siteSessionRecordLinks,
} from '../src/lib/person-record-links.js';

void test('a class roster links that learner to existing class and record routes', () => {
  assert.deepEqual(
    personRecordLinks({ personId: 'person-1', classId: 'class-1' }),
    [
      {
        href: '/teaching/classes/class-1?view=curriculum',
        label: 'Class curriculum',
      },
      {
        href: '/attendance?learnerId=person-1',
        label: 'Attendance',
      },
      {
        href: '/teaching/classes/class-1/support/person-1',
        label: 'Support and safety',
      },
      {
        href: '/registrar?learnerId=person-1',
        label: 'Issued records',
      },
    ],
  );
});

void test('an academic student has no class support or curriculum route', () => {
  assert.deepEqual(
    personRecordLinks({ personId: 'person-1' }).map((link) => link.label),
    ['Attendance', 'Issued records'],
  );
});

void test('a site session row links the class and learner records that row already identifies', () => {
  const shared = {
    learnerId: 'person-1',
    classId: 'class-1',
    occurrenceId: 'session-1',
  };
  assert.deepEqual(
    siteSessionRecordLinks({
      ...shared,
      teacher: false,
      instructional: false,
    }).map((link) => link.label),
    ['Class', 'Official daily attendance', 'Issued records'],
  );
  assert.deepEqual(
    siteSessionRecordLinks({
      ...shared,
      teacher: true,
      instructional: true,
    }),
    [
      { href: '/classes/class-1', label: 'Class' },
      {
        href: '/teaching/classes/class-1?view=curriculum',
        label: 'Class curriculum',
      },
      {
        href: '/attendance?learnerId=person-1',
        label: 'Official daily attendance',
      },
      { href: '/sessions/session-1', label: 'Session' },
      {
        href: '/sessions/session-1/support/person-1',
        label: 'Support and safety',
      },
      { href: '/registrar?learnerId=person-1', label: 'Issued records' },
    ],
  );
});

void test('a class record links each learner and an instructional session', () => {
  const shared = { personId: 'person-1', classId: 'class-1' };
  assert.deepEqual(
    classRosterRecordLinks({
      ...shared,
      teacher: false,
      instructional: false,
    }).map((link) => link.label),
    ['Attendance', 'Issued records'],
  );
  assert.deepEqual(
    classRosterRecordLinks({
      ...shared,
      teacher: true,
      instructional: true,
    }),
    [
      {
        href: '/teaching/classes/class-1?view=curriculum',
        label: 'Class curriculum',
      },
      { href: '/attendance?learnerId=person-1', label: 'Attendance' },
      {
        href: '/teaching/classes/class-1/support/person-1',
        label: 'Support and safety',
      },
      { href: '/registrar?learnerId=person-1', label: 'Issued records' },
    ],
  );
  assert.deepEqual(classOccurrenceLink('session-1'), {
    href: '/sessions/session-1',
    label: 'Session',
  });
});

void test('an enrollment placement opens the deployment it already names', () => {
  assert.deepEqual(deploymentRecordLink('deployment-1'), {
    href: '/deployments/deployment-1',
    label: 'Deployment',
  });
});

void test('attendance and transcripts filter the loaded collection by learner', () => {
  const loaded = [{ learnerId: 'person-1' }, { learnerId: 'person-2' }];
  assert.deepEqual(matchingLearner(loaded, null), loaded);
  assert.deepEqual(matchingLearner(loaded, 'person-2'), [
    { learnerId: 'person-2' },
  ]);
});
