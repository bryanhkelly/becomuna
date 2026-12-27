import assert from 'node:assert/strict';
import test from 'node:test';
import {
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
  websiteTasks,
  workGroupTitle,
  type WorkGroup,
} from '../src/lib/staff-work.js';

const now = Date.parse('2026-12-27T12:00:00Z');
const as = <T>(value: object) => value as T;
type Arg<T extends (...args: never[]) => unknown> = Parameters<T>[0][number];

const task = (id: string) => ({
  id,
  title: id,
  actionLabel: 'Open',
  actionAllowed: true,
  href: `/${id}`,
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
    [['2 submissions to grade', '/work']],
  );
});

void test('a list that did not load fully is a lower bound', () => {
  const partial = group({ items: [task('a')], complete: false });
  assert.deepEqual(
    summarizeWork([partial]).map((item) => [item.title, item.href]),
    [['At least 1 submission to grade', '/work']],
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
    sessionAttendanceTasks([base]).map((item) => [item.description, item.href]),
    [['Learners not recorded: 1 of 2', '/sessions/s1']],
  );
  assert.deepEqual(
    sessionAttendanceTasks([
      { ...base, recordedIds: new Set(['a', 'b']) },
      { ...base, recordable: false },
      { ...base, participantIds: [] },
    ]),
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
  const names = new Map([['p1', 'Mila Harbor']]);
  const notice = (learnerId: string, state = 'submitted') =>
    as<Arg<typeof absenceNoticeTasks>>({
      noticeId: learnerId,
      learnerId,
      state,
    });
  assert.deepEqual(
    absenceNoticeTasks(
      [notice('p1'), notice('p2'), notice('p1', 'acknowledged')],
      names,
    ).map((item) => item.title),
    ['Mila Harbor', 'A learner outside your directory'],
  );
  const excuse = (decision: string, reviewable: boolean) =>
    as<Arg<typeof excuseTasks>>({ learnerId: 'p1', decision, reviewable });
  assert.equal(
    excuseTasks(
      [
        excuse('pending', true),
        excuse('pending', false),
        excuse('approved', true),
      ],
      names,
    ).length,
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
    transferTasks([transfer('open', []), transfer('completed', [])]).map(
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
    attendanceGapTasks([
      attendance('2026-12-25', '2'),
      attendance('2026-12-26', '0'),
      attendance('2026-12-27', '1'),
    ]).map((item) => item.title),
    ['2026-12-27', '2026-12-25'],
  );
});
