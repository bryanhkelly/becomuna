import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cannotWait,
  classDates,
  dueLine,
  learningTime,
  workStatus,
  type LearningWork,
  type MyLearningClass,
} from '../src/lib/my-learning.js';
import {
  projectLearningClasses,
  projectMyLearning,
  nextTask,
  resumeCard,
} from '../src/lib/my-learning-presentation.js';

const activity = (activityId: string) => ({
  activityId,
  title: `Activity ${activityId}`,
  lessonTitle: 'Lesson',
  unitTitle: 'Unit',
});

const course = (
  classId: string,
  extra: Partial<MyLearningClass> = {},
): MyLearningClass => ({
  classId,
  classEnrollmentId: `placement-${classId}`,
  enrollmentId: `enrollment-${classId}`,
  title: `Class ${classId}`,
  organizationId: 'school',
  organizationName: 'North college',
  programTitle: 'Leadership',
  state: 'active',
  creditMode: 'noncredit',
  deliveryMode: 'self_paced',
  startsAt: null,
  endsAt: null,
  timezone: 'America/Los_Angeles',
  activityCount: 3,
  completedActivityCount: 0,
  confirmedMinutes: 0,
  nextActivity: activity('first'),
  lastActivity: null,
  lastAssignment: null,
  lastAssessment: null,
  nextSession: null,
  ...extra,
});

const work = (id: string, extra: Partial<LearningWork> = {}): LearningWork => ({
  kind: 'assignment',
  id,
  classId: 'a',
  title: `Work ${id}`,
  classTitle: 'Class a',
  organizationName: 'North college',
  need: 'due',
  overdue: false,
  dueAt: null,
  timezone: 'America/Los_Angeles',
  ...extra,
});

void test('nothing started: the first class starts at its first lesson', () => {
  const card = resumeCard({ classes: [course('a'), course('b')], work: [] });
  assert.equal(card?.id, 'a');
  assert.equal(card?.activityLabel, 'Start here');
  assert.equal(card?.resumeLabel, 'Start learning');
  assert.equal(
    card?.resumeHref,
    '/learning/classes/a?view=curriculum&activity=first',
  );
});

void test('several classes: the one opened last goes on where they stopped', () => {
  const card = resumeCard({
    classes: [
      course('a', {
        lastActivity: { ...activity('first'), at: '2027-01-19T10:00:00Z' },
      }),
      course('b', {
        completedActivityCount: 1,
        nextActivity: activity('second'),
        lastActivity: { ...activity('second'), at: '2027-01-20T10:00:00Z' },
      }),
    ],
    work: [],
  });
  assert.equal(card?.id, 'b');
  assert.equal(card?.activityLabel, 'Where you stopped');
  assert.deepEqual(card?.progress, {
    value: 1,
    max: 3,
    description: '1 of 3 activities completed',
  });
});

void test('an assignment opened last comes back while it is still to hand in', () => {
  const opened = (open: boolean) =>
    resumeCard({
      classes: [
        course('a', {
          completedActivityCount: 1,
          nextActivity: activity('second'),
          lastActivity: { ...activity('first'), at: '2027-01-19T10:00:00Z' },
          lastAssignment: {
            assignmentId: 'essay',
            title: 'Essay',
            at: '2027-01-20T10:00:00Z',
            open,
          },
        }),
      ],
      work: [],
    });
  assert.equal(opened(true)?.next, 'Essay');
  assert.match(opened(true)?.resumeHref ?? '', /assignment=essay/);
  assert.equal(opened(false)?.next, 'Activity second');
  assert.equal(opened(false)?.activityLabel, 'Up next');
});

void test('a quiz left half way opens that exact quiz', () => {
  const quiz = (at: string) =>
    resumeCard({
      classes: [
        course('a', {
          lastActivity: { ...activity('first'), at: '2027-01-19T10:00:00Z' },
          lastAssessment: { administrationId: 'quiz', title: 'Quiz 1', at },
        }),
      ],
      work: [],
    });
  const last = quiz('2027-01-20T10:00:00Z');
  assert.equal(last?.next, 'Quiz 1');
  assert.equal(last?.activityLabel, 'Where you stopped');
  assert.equal(
    last?.resumeHref,
    '/learning/classes/a?view=assessment&administration=quiz',
  );
  // A lesson opened after it comes first.
  assert.equal(quiz('2027-01-18T10:00:00Z')?.next, 'Activity first');
});

void test('the notice names the first thing that cannot wait', () => {
  const now = new Date('2027-01-20T12:00:00Z');
  const first = (extra: Partial<LearningWork>) =>
    cannotWait({ work: [work('a', extra)] }, now)?.id;
  assert.equal(first({ overdue: true }), 'a');
  assert.equal(first({ need: 'returned' }), 'a');
  assert.equal(first({ dueAt: '2027-01-20T12:30:00Z' }), 'a');
  assert.equal(first({ dueAt: '2027-01-25T12:00:00Z' }), undefined);
  assert.equal(first({}), undefined);
});

void test('the next task opens what cannot wait, unless the page already does', () => {
  const now = new Date('2027-01-20T12:00:00Z');
  const totals = (overdue: number) =>
    ({ overdue }) as Parameters<typeof nextTask>[0]['totals'];
  const late = work('a', { overdue: true });
  const task = nextTask({ work: [late], totals: totals(2) }, undefined, now);
  assert.equal(task?.title, 'Work a');
  assert.equal(task?.status?.label, 'Overdue');
  assert.match(task?.detail ?? '', /First of 2 overdue$/);
  const today = work('b', { dueAt: '2027-01-20T12:30:00Z' });
  const dueToday = nextTask({ work: [today], totals: totals(0) }, '', now);
  assert.equal(dueToday?.status?.label, 'Due today');
  assert.equal(
    nextTask({ work: [today], totals: totals(0) }, dueToday?.action.href, now),
    undefined,
  );
  assert.equal(nextTask({ work: [], totals: totals(0) }, '', now), undefined);
});

void test('lessons done: work that waits is next, then nothing', () => {
  const done = course('a', { completedActivityCount: 3, nextActivity: null });
  assert.equal(
    resumeCard({ classes: [done], work: [work('late')] })?.next,
    'Work late',
  );
  assert.equal(resumeCard({ classes: [done], work: [] }), undefined);
});

void test('the next date is said with the lesson, and late work is not a next date', () => {
  const dueAt = '2027-01-20T10:00:00Z';
  const card = resumeCard({
    classes: [course('a')],
    work: [
      work('late', { dueAt, overdue: true }),
      work('undated'),
      work('soon', { dueAt }),
    ],
  });
  assert.match(card?.activityMeta ?? '', /^Next due: Work soon\. Due /);
});

void test('a class that ended offers nothing to go on with and keeps its outcome', () => {
  const classes = [
    course('a', { state: 'completed' }),
    course('b', { state: 'withdrawn' }),
  ];
  assert.equal(resumeCard({ classes, work: [] }), undefined);
  assert.deepEqual(
    projectMyLearning({ classes, work: [] }).map((item) => [
      item.status.label,
      item.status.category,
      item.next,
    ]),
    [
      ['Completed', 'completed', undefined],
      ['Withdrawn', 'other', undefined],
    ],
  );
});

void test('classes read for another person never claim an enrollment outcome', () => {
  const result = projectLearningClasses({
    complete: false,
    items: [
      {
        id: 'a',
        title: 'Class a',
        state: 'completed',
        deliveryMode: 'self_paced',
        // 11 PM on January 17 in Denver is already January 18 in UTC.
        startsAt: '2027-01-18T06:00:00.000Z',
        endsAt: '2027-03-06T06:59:00.000Z',
        timezone: 'America/Denver',
      },
    ],
  });
  assert.equal(result.items[0]?.dates, 'Jan 17, 2027 to Mar 5, 2027');
  assert.equal(result.complete, false);
  assert.equal(result.items[0]?.status.category, 'other');
  assert.equal(result.items[0]?.status.label, 'Enrollment status unavailable');
  assert.equal(result.items[0]?.delivery, 'Self-paced');
});

void test('dates belong to the class, and late work says so', () => {
  // 11 PM on January 17 in Los Angeles is already January 18 in UTC.
  assert.match(
    classDates(course('a', { startsAt: '2027-01-18T07:00:00Z' })),
    /^From .*17/,
  );
  assert.equal(classDates(course('a')), 'Dates not set');
  assert.equal(dueLine(work('a')), 'No due date');
  const due = { dueAt: '2027-01-20T10:00:00Z' };
  assert.match(dueLine(work('a', due)), /^Due /);
  assert.match(dueLine(work('a', { ...due, overdue: true })), /^Was due /);
  assert.equal(workStatus(work('a')), undefined);
  assert.equal(workStatus(work('a', { need: 'missing' }))?.label, 'Overdue');
  // An assessment has no lateness state of its own.
  assert.equal(workStatus(work('a', { overdue: true }))?.label, 'Overdue');
});

void test('learning time is said in hours and minutes', () => {
  assert.deepEqual([0, 1, 60, 135.4].map(learningTime), [
    '0 minutes',
    '1 minute',
    '1 hour',
    '2 hours 15 minutes',
  ]);
});
