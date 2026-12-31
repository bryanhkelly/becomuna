import assert from 'node:assert/strict';
import test from 'node:test';
import { staffClashText } from '../src/lib/class-clashes.js';
import {
  acceptedClashes,
  dateChoices,
  dateKey,
  datesSummary,
  moveRequest,
  NO_PLAN,
  setupRequest,
  weeklyTimesProblem,
  type ClassDate,
} from '../src/lib/class-dates.js';

const ZONE = 'America/Denver';
const time = (
  weekday: number,
  startTime: string,
  endTime = '',
  place = '',
) => ({ weekday, startTime, endTime, place });
const date = (
  day: string,
  more: Partial<Pick<ClassDate, 'chosen' | 'problem' | 'clashes'>> = {},
): ClassDate => ({
  date: day,
  startTime: '18:00',
  startsAt: `${day}T18:00:00Z`,
  endsAt: `${day}T20:00:00Z`,
  place: null,
  chosen: true,
  problem: null,
  clashes: [],
  plannedSession: null,
  title: null,
  minutes: null,
  lessons: [],
  sessionId: null,
  movesFrom: null,
  movesFromEnd: null,
  ...more,
});

void test('dates are looked up only when the form is complete', () => {
  const values = {
    planKey: 'evenings',
    firstDate: '2027-01-18',
    lastDate: '',
    sessions: '',
    times: [time(2, '18:00', '', 'online'), time(4, '17:00', '18:30')],
  };
  assert.deepEqual(setupRequest(values, ZONE), {
    planKey: 'evenings',
    firstDate: '2027-01-18',
    timezone: ZONE,
    slots: [
      { weekday: 2, startTime: '18:00', place: 'online' },
      { weekday: 4, startTime: '17:00', endTime: '18:30' },
    ],
  });
  // Without a plan each session needs an end, and the list needs one too.
  const free = {
    ...values,
    planKey: NO_PLAN,
    times: [time(2, '18:00', '20:00')],
  };
  assert.equal(setupRequest(free, ZONE), undefined);
  assert.equal(setupRequest({ ...free, sessions: 6 }, ZONE)?.sessions, 6);
  assert.equal(
    setupRequest({ ...values, planKey: NO_PLAN, sessions: 6 }, ZONE),
    undefined,
  );
  // A term bounds the days.
  const term = { startsOn: '2027-01-18', endsOn: '2027-05-28' };
  assert.equal(setupRequest(free, ZONE, term)?.lastDate, '2027-05-28');
  assert.equal(
    setupRequest({ ...free, lastDate: '2027-03-05' }, ZONE, term)?.lastDate,
    '2027-03-05',
  );
  assert.equal(
    setupRequest({ ...free, firstDate: '2027-01-11' }, ZONE, term),
    undefined,
  );
  assert.equal(moveRequest({ ...values, sessionIds: [] }, ZONE), undefined);
  assert.deepEqual(
    moveRequest({ ...values, sessionIds: ['a'] }, ZONE)?.sessionIds,
    ['a'],
  );
});

void test('a day can have several times that do not overlap', () => {
  const problem = (times: unknown, needsEnd = false) =>
    weeklyTimesProblem(times, needsEnd);
  assert.match(problem([]) ?? '', /Add a day/);
  assert.match(problem([time(1, '')]) ?? '', /to start/);
  assert.match(problem([time(1, '09:00')], true) ?? '', /to end/);
  assert.match(problem([time(1, '09:00', '08:00')]) ?? '', /after it starts/);
  assert.equal(
    problem([time(1, '10:00', '11:00'), time(1, '09:00', '10:00')]),
    undefined,
  );
  assert.match(
    problem([time(1, '09:30', '11:00'), time(1, '09:00', '10:00')]) ?? '',
    /overlap/,
  );
  assert.match(problem([time(1, '09:00'), time(1, '09:00')]) ?? '', /overlap/);
});

void test('choices name a date with its time, and only chosen clashes are accepted', () => {
  assert.deepEqual(
    dateChoices({ '2027-01-26 18:00': true, '2027-01-19 18:00': false }),
    {
      skipDates: [{ date: '2027-01-19', startTime: '18:00' }],
      includeDates: [{ date: '2027-01-26', startTime: '18:00' }],
    },
  );
  assert.deepEqual(dateChoices(''), { skipDates: [], includeDates: [] });
  const clash = (key: string, kind: 'staff' | 'closure') => ({
    key,
    kind,
    personName: null,
    title: null,
    startsAt: null,
    endsAt: null,
    timezone: null,
  });
  const busy = date('2027-01-21', { clashes: [clash('teacher', 'staff')] });
  const closed = date('2027-01-26', {
    chosen: false,
    clashes: [clash('holiday', 'closure')],
  });
  assert.equal(dateKey(busy), '2027-01-21 18:00');
  assert.deepEqual(acceptedClashes([busy, closed]), ['teacher']);
});

void test('the summary says what is left without a date', () => {
  const two = [
    date('2027-01-19'),
    date('2027-01-21'),
    date('2027-01-26', { chosen: false }),
  ];
  assert.equal(datesSummary([], {}), 'No date falls on those days.');
  assert.equal(datesSummary(two, {}), '2 dates will get a session.');
  assert.equal(
    datesSummary(two, { planned: 3 }),
    '2 dates will get a session. 1 planned session will still have no date.',
  );
  assert.equal(datesSummary(two, { moving: 2 }), '2 sessions will move.');
  assert.match(datesSummary(two, { moving: 4 }), /^Only 2 of 4 sessions/);
});

void test('a busy teacher is named with at most five sessions', () => {
  const clashes = Array.from({ length: 7 }, (_, index) => ({
    sessionId: String(index),
    title: 'Pottery',
    startsAt: `2027-01-1${index}T18:00:00Z`,
    endsAt: `2027-01-1${index}T19:00:00Z`,
    otherTitle: index ? null : 'Writing',
  }));
  const text = staffClashText(clashes, 'UTC');
  assert.match(text, /during 7 sessions of this class/);
  assert.match(text, /\(Writing\)/);
  assert.match(text, /and 2 more\.$/);
});
