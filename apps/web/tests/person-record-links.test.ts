import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classOccurrenceLink,
  classRecordLink,
  classRosterRecordLinks,
  deploymentRecordLink,
  institutionalScopeLink,
  organizationRecordLink,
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

void test('whoever may open a person’s page gets that one link from every list', () => {
  const page = {
    href: '/organizations/org-1/people/person-1',
    label: 'Person record',
  };
  const learner = { classId: 'class-1', organizationId: 'org-1' };
  const staff = { teacher: true, instructional: true };
  assert.deepEqual(personRecordLinks({ personId: 'person-1', ...learner }), [
    page,
  ]);
  assert.deepEqual(
    classRosterRecordLinks({ personId: 'person-1', ...learner, ...staff }),
    [page],
  );
  assert.deepEqual(
    siteSessionRecordLinks({
      learnerId: 'person-1',
      occurrenceId: 'session-1',
      ...learner,
      ...staff,
    }),
    [{ href: '/classes/class-1', label: 'Class' }, page],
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
    label: 'Site program',
  });
});

void test('a credential grant opens the class it already names', () => {
  assert.deepEqual(classRecordLink('class-1'), {
    href: '/classes/class-1',
    label: 'Class',
  });
});

void test('a catalog publisher opens the organization it already names', () => {
  assert.deepEqual(organizationRecordLink('org-1'), {
    href: '/organizations/org-1',
    label: 'Organization',
  });
});

void test('an institutional assignment opens the scope record that already exists', () => {
  const organizationId = 'org-1';
  assert.deepEqual(
    institutionalScopeLink({
      organizationId,
      scopeKind: 'organization',
      scopeId: 'org-2',
    }),
    { href: '/organizations/org-2', label: 'Organization' },
  );
  assert.deepEqual(
    institutionalScopeLink({
      organizationId,
      scopeKind: 'class',
      scopeId: 'class-1',
    }),
    { href: '/classes/class-1', label: 'Class' },
  );
  assert.deepEqual(
    institutionalScopeLink({
      organizationId,
      scopeKind: 'site',
      scopeId: 'site-1',
    }),
    {
      href: '/organizations/org-1/sites/site-1/settings',
      label: 'Site',
    },
  );
  assert.equal(
    institutionalScopeLink({
      organizationId,
      scopeKind: 'operation',
      scopeId: 'operation-1',
    }),
    null,
  );
  assert.equal(
    institutionalScopeLink({
      organizationId,
      scopeKind: 'network',
      scopeId: 'network-1',
    }),
    null,
  );
});

void test('attendance and transcripts filter the loaded collection by learner', () => {
  const loaded = [{ learnerId: 'person-1' }, { learnerId: 'person-2' }];
  assert.deepEqual(matchingLearner(loaded, null), loaded);
  assert.deepEqual(matchingLearner(loaded, 'person-2'), [
    { learnerId: 'person-2' },
  ]);
});
