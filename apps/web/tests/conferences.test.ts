import assert from 'node:assert/strict';
import test from 'node:test';
import {
  availableSlots,
  conferenceOutcome,
  conferenceStatus,
  conferenceWhen,
  orderedConferences,
  upcomingConferences,
  requestedConference,
} from '../src/lib/conferences.js';

const now = Date.parse('2026-12-27T12:00:00Z');
const booking = (id: string, day: string | null, state = 'booked') => ({
  id,
  seriesId: 's',
  title: 'Autumn conferences',
  state,
  learnerId: 'mila',
  startsAt: day && `${day}T15:00:00Z`,
  endsAt: day && `${day}T15:15:00Z`,
});

void test('upcoming conferences are booked, still ahead and soonest first', () => {
  const items = [
    booking('later', '2027-02-01'),
    booking('past', '2026-12-01'),
    booking('soon', '2027-01-02'),
    booking('cancelled', '2027-01-01', 'cancelled'),
    booking('undated', null),
  ];
  assert.deepEqual(
    upcomingConferences(items, now).map((item) => item.id),
    ['soon', 'later'],
  );
  assert.deepEqual(
    orderedConferences(items, now).map((item) => item.id),
    ['soon', 'later', 'cancelled', 'past', 'undated'],
  );
});

void test('only times with room are offered, and a move stays in its series', () => {
  const slot = (id: string, seriesId: string, remaining: number) => ({
    id,
    seriesId,
    remaining,
    title: 'Conference',
    startsAt: '2027-01-02T15:00:00Z',
    endsAt: null,
  });
  const slots = [slot('a', 's', 1), slot('b', 's', 0), slot('c', 't', 2)];
  assert.deepEqual(
    availableSlots(slots).map((item) => item.id),
    ['a', 'c'],
  );
  assert.deepEqual(
    availableSlots(slots, 's').map((item) => item.id),
    ['a'],
  );
});

void test('a booking says whether the conversation happened only once recorded', () => {
  assert.equal(conferenceOutcome('booked'), '\u2014');
  assert.equal(conferenceOutcome('completed'), 'Held');
  assert.equal(conferenceOutcome('no_show'), 'No show');
  assert.equal(conferenceStatus('no_show').label, 'No show');
});

void test('a time says its date once unless it ends on another day', () => {
  const year = /2027/g;
  const count = (startsAt: string | null, endsAt: string | null) =>
    conferenceWhen({ startsAt, endsAt }).match(year)?.length ?? 0;
  assert.equal(count('2027-01-05T12:00:00Z', '2027-01-05T12:15:00Z'), 1);
  assert.equal(count('2027-01-05T12:00:00Z', '2027-01-08T12:00:00Z'), 2);
  assert.equal(count('2027-01-05T12:00:00Z', null), 1);
  assert.equal(
    conferenceWhen({ startsAt: null, endsAt: null }),
    'Not scheduled',
  );
});

void test('an address opens one conference by id or by when it happens', () => {
  const base = { title: 'Winter', learnerId: 'l', endsAt: null };
  const at = '2026-12-31T17:00:00.000Z';
  const items = [
    { ...base, id: 'a', seriesId: 's1', state: 'cancelled', startsAt: at },
    { ...base, id: 'b', seriesId: 's1', state: 'booked', startsAt: at },
    { ...base, id: 'c', seriesId: 's2', state: 'booked', startsAt: at },
  ];
  const opened = (query: Record<string, string>) =>
    requestedConference(items, new URLSearchParams(query))?.id;
  assert.equal(opened({ conference: 'a' }), 'a');
  assert.equal(opened({ at, series: 's1' }), 'b');
  assert.equal(opened({ at, series: 's2' }), 'c');
  assert.equal(opened({ at: '2026-12-31T09:00:00-08:00' }), 'b');
  assert.equal(opened({ conference: 'gone' }), undefined);
  assert.equal(opened({}), undefined);
});
