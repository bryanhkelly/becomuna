import assert from 'node:assert/strict';
import test from 'node:test';
import {
  absenceCallTasks,
  absenceNoticeTasks,
  attendanceGapTasks,
  courseChangeTasks,
  endedSessions,
  excuseTasks,
  roomDutyTasks,
  sessionAttendanceTasks,
  submissionTasks,
  summarizeWork,
  transferTasks,
  tutoringTasks,
  tutorSessionTasks,
  websiteTasks,
  workByUrgency,
  workGroupTitle,
  type WorkGroup,
  type WorkTask,
} from '../src/lib/staff-work.js';

const now = Date.parse('2026-12-27T12:00:00Z');
const today = '2026-12-27';
const as = <T>(value: object) => value as T;
type Arg<T extends (...args: never[]) => unknown> = Parameters<T>[0][number];

const task = (id: string, fields: Partial<WorkTask> = {}): WorkTask => ({
  id,
  urgency: 'waiting',
  title: id,
  actionLabel: 'Open',
  actionAllowed: true,
  href: `/${id}`,
  ...fields,
});
const group = (fields: Partial<WorkGroup>): WorkGroup => ({
  id: 'grade',
  title: 'Work to grade',
  noun: ['submission to grade', 'submissions to grade'],
  items: [],
  complete: true,
  ...fields,
});

void test('Home shows one line for each kind of work', () => {
  assert.deepEqual(summarizeWork([group({})]), []);
  assert.deepEqual(summarizeWork([group({ items: [task('a')] })]), [task('a')]);
  const several = summarizeWork([group({ items: [task('a'), task('b')] })]);
  assert.deepEqual(
    several.map((item) => [item.title, item.href]),
    [['2 submissions to grade', '/work?type=grade']],
  );
});

void test('a list that did not load fully is a lower bound', () => {
  const partial = group({ items: [task('a')], complete: false });
  assert.deepEqual(
    summarizeWork([partial]).map((item) => [item.title, item.href]),
    [['At least 1 submission to grade', '/work?type=grade']],
  );
  assert.equal(workGroupTitle(partial), 'Work to grade (at least 1)');
  assert.equal(
    workGroupTitle({ ...partial, complete: true }),
    'Work to grade (1)',
  );
});

void test('submitted work splits into grading and release, oldest first', () => {
  const submission = (id: string, fields: object) =>
    as<Parameters<typeof submissionTasks>[0][number]['submissions'][number]>({
      id,
      assignmentTitle: 'Essay',
      givenName: 'Sam',
      familyName: id,
      state: 'submitted',
      expectedHead: 0,
      releasableGradeRevisionId: null,
      submittedAt: '2026-12-20T12:00:00Z',
      ...fields,
    });
  const classes = [
    {
      id: 'c1',
      title: 'Writing',
      submissions: [
        submission('late', { submittedAt: '2026-12-22T12:00:00Z' }),
        submission('early', {}),
        submission('graded', {
          expectedHead: 1,
          releasableGradeRevisionId: 'r',
        }),
        submission('done', { expectedHead: 1 }),
      ],
    },
  ];
  assert.deepEqual(
    submissionTasks(classes, 'grade').map((item) => item.title),
    ['Essay: Sam early', 'Essay: Sam late'],
  );
  assert.deepEqual(
    submissionTasks(classes, 'release').map((item) => item.href),
    ['/teaching/classes/c1?view=assignments&submission=graded'],
  );
});

const session = (id: string, endsAt: string, state = 'completed') =>
  as<Arg<typeof endedSessions>>({ id, title: id, state, endsAt });

void test('only recent, ended, uncancelled sessions are checked', () => {
  assert.deepEqual(
    endedSessions(
      [
        session('older', '2026-12-20T12:00:00Z'),
        session('recent', '2026-12-26T12:00:00Z'),
        session('future', '2026-12-28T12:00:00Z'),
        session('too-old', '2026-12-01T12:00:00Z'),
        session('cancelled', '2026-12-26T12:00:00Z', 'cancelled'),
      ],
      now,
    ).map((item) => item.id),
    ['recent', 'older'],
  );
});

void test('attendance is listed only while it is missing and can be recorded', () => {
  const base = {
    session: session('s1', '2026-12-26T12:00:00Z'),
    participantIds: ['a', 'b'],
    recordedIds: new Set(['a']),
    recordable: true,
  };
  assert.deepEqual(
    sessionAttendanceTasks([base], today).map((item) => [
      item.description,
      item.href,
    ]),
    [['Learners not recorded: 1 of 2', '/sessions/s1']],
  );
  assert.deepEqual(
    sessionAttendanceTasks(
      [
        { ...base, recordedIds: new Set(['a', 'b']) },
        { ...base, recordable: false },
        { ...base, participantIds: [] },
      ],
      today,
    ),
    [],
  );
});

void test('duties leave the list when released or over', () => {
  const duty = (id: string, fields: object) =>
    as<Arg<typeof roomDutyTasks>>({
      id,
      spaceName: id,
      startsAt: '2026-12-27T13:00:00Z',
      endsAt: '2026-12-27T14:00:00Z',
      releasedAt: null,
      ...fields,
    });
  assert.deepEqual(
    roomDutyTasks(
      [
        duty('today', {}),
        duty('released', { releasedAt: '2026-12-27T10:00:00Z' }),
        duty('over', { endsAt: '2026-12-27T11:00:00Z' }),
        duty('tomorrow', { startsAt: '2026-12-28T13:00:00Z' }),
      ],
      now,
      '2026-12-28T00:00:00Z',
    ).map((item) => item.title),
    ['today'],
  );
});

void test('registrar requests show names, never ids, and only what can be decided', () => {
  const notice = (learnerId: string, state = 'submitted') =>
    as<Arg<typeof absenceNoticeTasks>>({
      noticeId: learnerId,
      learnerId,
      learnerName: learnerId === 'p1' ? 'Mila Harbor' : 'Ana Reyes',
      state,
    });
  assert.deepEqual(
    absenceNoticeTasks(
      [notice('p1'), notice('p2'), notice('p1', 'acknowledged')],
      today,
    ).map((item) => item.title),
    ['Mila Harbor', 'Ana Reyes'],
  );
  const excuse = (decision: string, reviewable: boolean) =>
    as<Arg<typeof excuseTasks>>({ learnerId: 'p1', decision, reviewable });
  assert.equal(
    excuseTasks([
      excuse('pending', true),
      excuse('pending', false),
      excuse('approved', true),
    ]).length,
    1,
  );
  const change = (state: string, guardianState: string) =>
    as<Arg<typeof courseChangeTasks>>({
      id: guardianState,
      state,
      guardianState,
      kind: 'add',
      classTitle: 'Clay',
      givenName: 'Mila',
      familyName: 'Harbor',
      createdAt: null,
    });
  assert.deepEqual(
    courseChangeTasks([
      change('open', 'pending'),
      change('open', 'approved'),
      change('approved', 'approved'),
    ]).map((item) => item.description),
    ['Add Clay'],
  );
  const transfer = (state: string, transcripts: object[]) =>
    as<Arg<typeof transferTasks>>({
      id: state,
      state,
      transcripts,
      givenName: 'Mila',
      familyName: 'Harbor',
      destinationName: 'North School',
      lastDay: null,
    });
  assert.deepEqual(
    transferTasks([transfer('open', []), transfer('completed', [])], today).map(
      (item) => item.status,
    ),
    ['Needs a transcript'],
  );
});

void test('site work lists unpublished website changes and unrecorded days', () => {
  const site = as<Parameters<typeof websiteTasks>[0][number]['site']>({
    siteId: 's',
    organizationId: 'o',
    siteName: 'Harbor',
  });
  const website = (
    id: string,
    latestRevision: number | null,
    publishedRevision: number | null,
  ) =>
    as<Parameters<typeof websiteTasks>[0][number]['websites'][number]>({
      id,
      name: id,
      latestRevision,
      publishedRevision,
    });
  assert.deepEqual(
    websiteTasks([
      {
        site,
        websites: [
          website('same', 2, 2),
          website('changed', 3, 2),
          website('new', 1, null),
          website('empty', null, null),
        ],
      },
    ]).map((item) => [item.title, item.status]),
    [
      ['changed', 'Changed'],
      ['new', 'Not published'],
    ],
  );
  const attendance = (attendanceDate: string, unmarked: string) =>
    as<Arg<typeof attendanceGapTasks>>({
      attendanceDate,
      unmarked,
      expected: '5',
    });
  assert.deepEqual(
    attendanceGapTasks(
      [
        attendance('2026-12-25', '2'),
        attendance('2026-12-26', '0'),
        attendance('2026-12-27', '1'),
      ],
      today,
    ).map((item) => [item.title, item.urgency, item.href]),
    [
      ['Dec 27, 2026', 'today', '/attendance?date=2026-12-27'],
      ['Dec 25, 2026', 'overdue', '/attendance?date=2026-12-25'],
    ],
  );
});

void test('the queue puts overdue work first, then today, then what is waiting', () => {
  const sections = workByUrgency([
    group({
      items: [
        task('undated'),
        task('newer', { since: '2026-12-20T12:00:00Z' }),
        task('older', { since: '2026-12-01T12:00:00Z' }),
      ],
    }),
    group({
      id: 'attendance-gaps',
      noun: ['day with missing attendance', 'days with missing attendance'],
      complete: false,
      items: [
        task('now', { urgency: 'today', since: '2026-12-27' }),
        task('late', { urgency: 'overdue', since: '2026-12-26' }),
      ],
    }),
  ]);
  assert.deepEqual(
    sections.map((section) => [
      workGroupTitle(section),
      ...section.items.map((item) => item.id),
    ]),
    [
      ['Overdue (at least 1)', 'late'],
      ['Today (at least 1)', 'now'],
      ['Waiting (at least 3)', 'older', 'newer', 'undated'],
    ],
  );
  assert.equal(sections[0]?.items[0]?.kind, 'Day with missing attendance');
});

void test('Home lists the most urgent kind first and says what is overdue', () => {
  const summary = summarizeWork([
    group({ items: [task('a'), task('b')] }),
    group({
      id: 'excuses',
      noun: ['excuse', 'excuses'],
      items: [task('c', { urgency: 'overdue' }), task('d')],
    }),
  ]);
  assert.deepEqual(
    summary.map((item) => [item.title, item.status]),
    [
      ['2 excuses', '1 overdue'],
      ['2 submissions to grade', undefined],
    ],
  );
});

void test('only work with a real date is overdue, and each item opens itself', () => {
  const notice = (attendanceDate: string) =>
    as<Arg<typeof absenceNoticeTasks>>({
      noticeId: 'n1',
      learnerId: 'p',
      state: 'submitted',
      attendanceDate,
    });
  const row = (item: WorkTask | undefined) => [item?.urgency, item?.href];
  assert.deepEqual(
    ['2026-12-26', today, '2026-12-28'].map((date) =>
      row(absenceNoticeTasks([notice(date)], today)[0]),
    ),
    ['overdue', 'today', 'waiting'].map((urgency) => [
      urgency,
      '/attendance?notice=n1',
    ]),
  );
  assert.deepEqual(
    row(
      excuseTasks([
        as<Arg<typeof excuseTasks>>({
          requestId: 'e1',
          learnerId: 'p',
          decision: 'pending',
          reviewable: true,
          attendanceDate: '2026-12-01',
        }),
      ])[0],
    ),
    ['waiting', '/attendance?excuse=e1'],
  );
  const transfer = (lastDay: string | null) =>
    as<Arg<typeof transferTasks>>({
      id: 't1',
      learnerId: 'p1',
      state: 'open',
      transcripts: [],
      lastDay,
    });
  assert.deepEqual(
    [transfer('2026-12-01'), transfer(null)].map((item) =>
      row(transferTasks([item], today)[0]),
    ),
    [
      ['overdue', '/registrar?learnerId=p1&request=t1'],
      ['waiting', '/registrar?learnerId=p1&request=t1'],
    ],
  );
  assert.equal(
    courseChangeTasks([
      as<Arg<typeof courseChangeTasks>>({
        id: 'c1',
        state: 'open',
        guardianState: 'approved',
      }),
    ])[0]?.href,
    '/enrollments?queue=course-changes&request=c1',
  );
});

void test('tutoring waits for a tutor, for times, and for held sessions', () => {
  const purchase = (id: string, fields: object) =>
    as<Arg<typeof tutoringTasks>>({
      entitlementId: id,
      title: 'Fractions',
      learnerName: id,
      sessionCount: 2,
      tutorId: 't',
      boughtAt: '2026-12-20T12:00:00Z',
      sessions: [],
      ...fields,
    });
  const at = (day: number, state = 'planned') => ({
    sessionId: `s${day}`,
    startsAt: `2026-12-${day}T09:00:00Z`,
    endsAt: `2026-12-${day}T10:00:00Z`,
    state,
  });
  const tasks = tutoringTasks(
    [
      purchase('new', { tutorId: null }),
      purchase('times', { sessions: [at(28)] }),
      purchase('confirm', { sessions: [at(20, 'held'), at(21)] }),
      purchase('settled', { sessions: [at(28), at(20, 'confirmed')] }),
    ],
    now,
  );
  assert.deepEqual(
    tasks.map((item) => [item.title, item.description]),
    [
      ['new', 'Fractions · Needs a tutor'],
      ['times', 'Fractions · Needs 1 time'],
      ['confirm', 'Fractions · 2 sessions to confirm'],
    ],
  );
  assert.equal(tasks[0]?.href, '/work?tutoring=new');
});

void test('a tutor marks only their sessions that are over', () => {
  const session = (id: string, day: number, state = 'planned') =>
    as<Arg<typeof tutorSessionTasks>>({
      sessionId: id,
      eventId: `event-${id}`,
      title: 'Fractions',
      learnerName: 'Mila',
      startsAt: `2026-12-${day}T09:00:00Z`,
      endsAt: `2026-12-${day}T10:00:00Z`,
      state,
    });
  assert.deepEqual(
    tutorSessionTasks(
      [session('a', 20), session('b', 28), session('c', 20, 'held')],
      now,
    ).map((item) => item.href),
    ['/calendar/appointments/event-a'],
  );
});

void test('a student to call opens on that student at the front desk', () => {
  const student = {
    enrollmentId: 'e/1',
    givenName: 'Ada',
    familyName: 'Learner',
    gradeLevel: '4',
    programName: 'Harbor term',
    status: 'missing',
    contactAttempts: 2,
  };
  assert.deepEqual(
    absenceCallTasks([as<Arg<typeof absenceCallTasks>>(student)]),
    [
      {
        id: 'absence-call:e/1',
        title: 'Ada Learner',
        description: 'Grade 4 · Harbor term · Calls made: 2',
        status: 'Not seen yet',
        urgency: 'today',
        actionLabel: 'Call family',
        actionAllowed: true,
        href: '/attendance?student=e%2F1',
      },
    ],
  );
});
