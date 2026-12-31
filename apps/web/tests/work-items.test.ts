import assert from 'node:assert/strict';
import test from 'node:test';
import {
  homeTask,
  summarizeWork,
  workByUrgency,
  workKindChoices,
  workSummary,
  workKindIds,
  workTask,
  type WorkItem,
  type WorkKind,
  type WorkUrgency,
} from '../src/lib/work-items.js';
import { custodyHoldsPath } from '../src/lib/child-release.js';
import { publisherHubPath } from '../src/lib/publisher-hub.js';
import { recordPath } from '../src/lib/record-routes.js';
import { supportCaseloadPath } from '../src/lib/student-support.js';

const item = (kind: WorkKind, fields: Partial<WorkItem> = {}): WorkItem => ({
  key: `${kind}:r1`,
  kind,
  role: 'registrar',
  urgency: 'waiting',
  recordId: 'r1',
  title: 'Robotics',
  context: null,
  state: null,
  count: null,
  total: null,
  dueAt: null,
  dueOn: null,
  since: null,
  personId: 'p1',
  personName: 'Mila Harbor',
  organizationId: 'o1',
  organizationName: 'Harbor',
  operationId: 'op1',
  classId: 'c1',
  deploymentId: 'd1',
  siteId: 's1',
  launchId: null,
  ...fields,
});
const none = { overdue: 0, today: 0, upcoming: 0, waiting: 0 };
const count = (kind: WorkKind, by: Partial<Record<WorkUrgency, number>>) => ({
  ...none,
  ...by,
  kind,
  count: Object.values(by).reduce((total, value) => total + value, 0),
});

void test('every kind opens its own record', () => {
  const addresses: Record<WorkKind, string> = {
    assignments: '/learning/classes/c1?view=assignments&assignment=r1',
    'my-applications': '/discover/d1?personId=p1',
    'field-trips': '/learning/field-trips',
    'family-course-changes': workTask(item('family-course-changes')).href,
    'program-approvals': '/family',
    'study-groups': '/family/classes/c1/study-groups?learnerId=p1',
    'guardian-requests': '/family',
    'role-invitations': '/me/role-invitation',
    grade: '/teaching/classes/c1?view=assignments&submission=r1',
    release: '/teaching/classes/c1?view=assignments&submission=r1',
    'grade-reviews': '/teaching/classes/c1?view=grades',
    'session-attendance': '/sessions/r1',
    'room-duties': '/facilitation?duty=r1',
    'tutoring-sessions': '/calendar/appointments/r1',
    applications: '/enrollments?application=r1',
    'absence-calls': '/attendance?student=r1',
    'absence-notices': '/attendance?notice=r1',
    excuses: '/attendance?excuse=r1',
    'course-changes': '/enrollments?queue=course-changes&request=r1',
    tutoring: '/work?tutoring=r1',
    transfers: '/registrar?learnerId=p1&request=r1',
    'record-corrections': '/registrar',
    guardians: '/enrollments?queue=guardians',
    'site-setup': '/organizations/o1/sites/s1/launch',
    websites: '/organizations/o1/sites/s1/settings/website',
    'attendance-gaps': '/attendance?date=2026-12-24',
    'learning-hours': '/learning-hours?session=r1',
    'launch-approvals': '/platform/launch-approvals',
    assessments: '/learning/classes/c1?view=assessment&administration=r1',
    'seat-offers': '/register/c1?personId=p1',
    scoring: '/assessment-scoring/r1?classId=c1',
    results: '/teaching/classes/c1?view=assessments',
    'study-group-requests': '/teaching/classes/c1?view=study-groups',
    'class-check-ins': '/teaching/classes/c1?view=follow-up',
    'earlier-learning':
      '/organizations/o1/people/p1?section=learning&enrollment=r1',
    'seats-to-offer': '/enrollments?queue=waitlists',
    deferrals: '/enrollments?queue=deferred',
    inquiries: '/enrollments?queue=inquiries&people=new',
    'attendance-letters': '/attendance',
    'age-exceptions': '/enrollments?queue=applications',
    'message-reports': '/messages',
    'care-requests': '/student-services',
    qualifications: '/organizations/o1/people/p1?section=teaching',
    'site-documents': recordPath({
      kind: 'site-documents',
      organizationId: 'o1',
      siteId: 's1',
    }),
    disputes: publisherHubPath('sales'),
    'supplier-payables': publisherHubPath('sales'),
  };
  for (const kind of workKindIds) {
    const task = workTask(item(kind, { dueOn: '2026-12-24' }));
    assert.equal(task.href, addresses[kind], kind);
    assert.ok(task.title && task.actionLabel, kind);
    assert.doesNotMatch(
      `${task.title} ${task.description ?? ''}`,
      /undefined|null|r1|p1/,
      kind,
    );
  }
  assert.match(
    workTask(item('family-course-changes')).href,
    /p1.*course-changes|course-changes.*p1/,
  );
  assert.equal(
    workTask(item('site-setup', { state: 'started', launchId: 'l1' })).href,
    '/organizations/o1/operations/op1/sites/s1/launches/l1/studio',
  );
  assert.match(
    workTask(item('field-trips', { role: 'guardian' })).href,
    /p1.*field-trips|field-trips.*p1/,
  );
});

void test('an item says what it needs in plain words', () => {
  const read = (kind: WorkKind, fields: Partial<WorkItem>) => {
    const task = workTask(item(kind, fields));
    return [task.title, task.description, task.status];
  };
  assert.deepEqual(read('grade', { title: 'Essay', context: 'Writing' }), [
    'Essay: Mila Harbor',
    'Writing',
    undefined,
  ]);
  assert.deepEqual(read('course-changes', { state: 'add' }), [
    'Mila Harbor',
    'Add Robotics',
    undefined,
  ]);
  assert.deepEqual(
    [
      ['needs_tutor', null],
      ['needs_times', 1],
      ['needs_times', 2],
      ['confirm', 1],
      ['confirm', 2],
    ].map(
      ([state, amount]) =>
        workTask(
          item('tutoring', {
            state: state as string,
            count: amount as number | null,
          }),
        ).description,
    ),
    [
      'Robotics · Needs a tutor',
      'Robotics · Needs 1 time',
      'Robotics · Needs 2 times',
      'Robotics · 1 session to confirm',
      'Robotics · 2 sessions to confirm',
    ],
  );
  assert.deepEqual(read('session-attendance', { count: 1, total: 4 }), [
    'Robotics',
    'Learners not recorded: 1 of 4',
    undefined,
  ]);
  assert.deepEqual(read('absence-calls', { state: 'missing', count: 2 }), [
    'Mila Harbor',
    'Robotics · Calls made: 2',
    'Not seen yet',
  ]);
  assert.equal(read('assignments', { state: 'missing' })[2], 'Missing');
  assert.equal(read('assignments', { state: 'due' })[2], undefined);
  // The person's own application does not repeat their name; a child's does.
  assert.deepEqual(
    read('my-applications', { state: 'offer', role: 'learner' }),
    ['Reply to an offer', 'Robotics', undefined],
  );
  assert.equal(
    read('my-applications', { state: 'draft', role: 'guardian' })[1],
    'Mila Harbor · Robotics',
  );
});

void test('private requests are counted and never described', () => {
  for (const [state, href] of [
    ['health', '/enrollments?queue=health'],
    ['support', supportCaseloadPath],
    ['custody', custodyHoldsPath],
  ] as const) {
    const task = workTask(
      item('care-requests', {
        state,
        title: 'Harbor',
        personId: null,
        personName: null,
        count: 2,
      }),
    );
    assert.equal(task.href, href);
    assert.equal(task.title, 'Private requests for student services');
    assert.equal(task.description, 'Harbor · Waiting: 2');
    assert.equal(task.status, undefined);
  }
});

void test('results open where the next step is', () => {
  const at = (state: string) => workTask(item('results', { state })).href;
  assert.equal(at('review'), '/teaching/classes/c1?view=assessments');
  assert.equal(at('add'), at('review'));
  assert.equal(at('release'), at('review'));
  assert.equal(
    workTask(item('scoring', { state: 'returned', count: 1 })).description,
    'Returned to correct: 1',
  );
});

void test('headings follow the urgency and count work not shown yet', () => {
  const items = [
    item('transfers', { key: 'transfers:1', urgency: 'overdue' }),
    item('absence-calls', { key: 'absence-calls:1', urgency: 'today' }),
    item('transfers', { key: 'transfers:2', urgency: 'upcoming' }),
    item('applications', { key: 'applications:1' }),
  ];
  const counts = {
    counts: { overdue: 3, today: 1, upcoming: 1, waiting: 151 },
    kinds: [
      count('transfers', { overdue: 3, upcoming: 1 }),
      count('absence-calls', { today: 1 }),
      count('applications', { waiting: 151 }),
    ],
  };
  assert.deepEqual(
    workByUrgency(items, counts).map(({ title, total }) => [title, total]),
    [
      ['Overdue', 3],
      ['Today', 1],
      ['Upcoming', 1],
      ['Waiting', 151],
    ],
  );
  assert.deepEqual(
    workByUrgency(items.slice(0, 1), counts, 'transfers').map(
      ({ title, total }) => [title, total],
    ),
    [['Overdue', 3]],
  );
  assert.deepEqual(
    workKindChoices(counts, 'excuses').map(({ label, count: n }) => [label, n]),
    [
      ['Applications to review', 151],
      ['Absence calls', 1],
      ['Excuse requests', 0],
      ['Records transfers', 4],
    ],
  );
  assert.deepEqual(
    workSummary(counts, 'transfers').map(({ value, label }) => [value, label]),
    [
      [3, 'overdue'],
      [1, 'upcoming'],
    ],
  );
});

void test('Home shows one line for each kind, the most urgent first', () => {
  const only = item('transfers', { urgency: 'overdue' });
  const counts = {
    kinds: [
      count('applications', { waiting: 2 }),
      count('excuses', { waiting: 1 }),
      count('grade', { overdue: 1, waiting: 1 }),
      count('room-duties', { today: 1 }),
      count('transfers', { overdue: 1 }),
    ],
  };
  assert.deepEqual(
    summarizeWork([only], counts, ['room-duties']).map((task) => [
      task.title,
      task.status,
      task.href,
    ]),
    [
      ['2 submissions to grade', '1 overdue', '/work?type=grade'],
      ['Mila Harbor', 'Overdue', only && workTask(only).href],
      ['2 applications to review', undefined, '/work?type=applications'],
      // Counted, but beyond the items that were read.
      ['1 excuse request to review', undefined, '/work?type=excuses'],
    ],
  );
  assert.deepEqual(summarizeWork([], { kinds: [] }), []);
  // What the item itself says is kept.
  assert.equal(
    homeTask(item('assignments', { urgency: 'overdue', state: 'missing' }))
      .status,
    'Missing',
  );
});
