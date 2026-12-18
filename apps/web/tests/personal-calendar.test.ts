import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accountCalendarDestination,
  accountCalendarSourceLabel,
  orderPersonalCalendar,
  personalCalendarMonth,
} from '../src/lib/personal-calendar.js';

void test('calendar month rolls across the year in local time', () => {
  const range = personalCalendarMonth(2026, 11);
  assert.equal(range.startsAt, new Date(2026, 11, 1).toISOString());
  assert.equal(range.endsAt, new Date(2027, 0, 1).toISOString());
});

void test('account calendar keeps personal appointments off community events', () => {
  assert.equal(accountCalendarSourceLabel('learning'), 'Class session');
  assert.equal(accountCalendarSourceLabel('event'), 'Community event');
  assert.equal(accountCalendarSourceLabel('personal'), 'Personal appointment');
  assert.deepEqual(
    accountCalendarDestination({
      source: 'personal',
      id: '11111111-1111-4111-8111-111111111111',
    }),
    {
      href: '/me/calendar/events/11111111-1111-4111-8111-111111111111',
      label: 'Open appointment',
    },
  );
  assert.equal(
    accountCalendarDestination({ source: 'event', id: 'event' }).href,
    '/me/events',
  );
  assert.equal(
    accountCalendarDestination({ source: 'learning', id: 'class' }).href,
    '/me/settings/activity',
  );
});

void test('teaching, conferences and supervision open their workspace screens', () => {
  assert.deepEqual(
    accountCalendarDestination({
      source: 'teaching',
      id: 'occurrence',
      sourceId: 'class-1',
    }),
    { href: '/teaching/classes/class-1', label: 'Open class' },
  );
  assert.equal(
    accountCalendarDestination({ source: 'teaching', id: 'occurrence' }).href,
    '/teaching',
  );
  assert.equal(
    accountCalendarDestination({ source: 'conference', id: 'slot' }).href,
    '/conferences',
  );
  assert.equal(
    accountCalendarDestination({ source: 'supervision', id: 'block' }).href,
    '/teaching',
  );
  assert.equal(accountCalendarSourceLabel('supervision'), 'Supervision duty');
});

void test('calendar orders all collected pages chronologically', () => {
  const entries = [
    { id: 'b', startsAt: '2026-12-03T00:00:00Z' },
    { id: 'a', startsAt: '2026-12-01T00:00:00Z' },
    { id: 'c', startsAt: '2026-12-01T00:00:00Z' },
  ];
  assert.deepEqual(
    orderPersonalCalendar(entries).map((item) => item.id),
    ['a', 'c', 'b'],
  );
  assert.equal(entries[0]?.id, 'b');
});
