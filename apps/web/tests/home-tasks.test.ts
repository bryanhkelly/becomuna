import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applicationTasks,
  assignmentTasks,
  homeReads,
  scheduleEntries,
} from '../src/lib/home-tasks.js';

const now = Date.parse('2026-12-27T12:00:00Z');
const due = (id: string, startsAt: string, sourceId: string | null = 'c1') => ({
  id,
  sourceId,
  title: id,
  startsAt,
});
const submitted = (assignmentId: string) =>
  ({ assignmentId, state: 'submitted' }) as never;

void test('Home lists due work that is not submitted, soonest first', () => {
  const tasks = assignmentTasks(
    [
      due('later', '2026-12-30T12:00:00Z'),
      due('missed', '2026-12-20T12:00:00Z'),
      due('done', '2026-12-28T12:00:00Z'),
    ],
    new Map([['c1', { items: [submitted('done')], complete: true }]]),
    now,
  );
  assert.deepEqual(
    tasks.map((task) => [task.title, task.status]),
    [
      ['missed', 'Overdue'],
      ['later', undefined],
    ],
  );
});

void test('incomplete submission history never claims overdue work', () => {
  const tasks = assignmentTasks(
    [
      due('past', '2026-12-20T12:00:00Z'),
      due('next', '2026-12-28T12:00:00Z'),
      due('no-class', '2026-12-28T12:00:00Z', null),
    ],
    new Map(),
    now,
  );
  assert.deepEqual(
    tasks.map((task) => [task.title, task.status]),
    [['next', 'Submission not confirmed']],
  );
});

void test('applications need the applicant or the guardian, never both', () => {
  const application = (fields: object) =>
    ({
      applicationId: 'a',
      deploymentId: 'd',
      personId: 'p',
      deploymentName: 'Robotics',
      givenName: 'Sam',
      familyName: 'Lee',
      isSelf: true,
      state: 'submitted',
      offerState: null,
      openInformationRequests: 0,
      ...fields,
    }) as never;
  const items = [
    application({ offerState: 'pending' }),
    application({ isSelf: false, openInformationRequests: 1 }),
    application({}),
  ];
  assert.deepEqual(
    applicationTasks(items, false).map((task) => task.title),
    ['Reply to an offer'],
  );
  assert.deepEqual(
    applicationTasks(items, true).map((task) => task.description),
    ['Sam Lee · Robotics'],
  );
});

void test('a failed list is reported, not shown as empty', () => {
  const read = { loading: false, error: null, data: {} };
  assert.deepEqual(homeReads([read]), { loading: false, failed: false });
  assert.deepEqual(
    homeReads([
      read,
      { loading: false, error: new Error('x'), data: undefined },
    ]),
    { loading: false, failed: true },
  );
});

void test('schedule entries open the calendar and keep to the day range', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const item = {
    id,
    source: 'teaching',
    title: 'Robotics',
    startsAt: '2026-12-27T15:00:00Z',
    endsAt: '2026-12-27T16:00:00Z',
  };
  const range = {
    startsAt: '2026-12-27T00:00:00Z',
    endsAt: '2026-12-28T00:00:00Z',
  };
  const entries = scheduleEntries(
    [
      item,
      {
        ...item,
        startsAt: '2026-12-29T15:00:00Z',
        endsAt: '2026-12-29T16:00:00Z',
      },
    ],
    range,
  );
  assert.deepEqual(
    entries.map((entry) => entry.recordHref),
    [`/calendar/teaching/${id}`],
  );
});
