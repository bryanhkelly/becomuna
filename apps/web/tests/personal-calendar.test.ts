import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accountCalendarDestination,
  accountCalendarEntry,
  appointmentSlot,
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
      href: '/calendar/appointments/11111111-1111-4111-8111-111111111111',
      label: 'Open appointment',
    },
  );
  assert.equal(
    accountCalendarDestination({ source: 'event', id: 'event' }),
    undefined,
  );
  assert.equal(
    accountCalendarDestination({
      source: 'event',
      id: 'event',
      participantId: 'participant',
    })?.href,
    '/calendar/appointments/event',
  );
  assert.equal(
    accountCalendarDestination({ source: 'learning', id: 'class' })?.href,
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
    accountCalendarDestination({ source: 'teaching', id: 'occurrence' })?.href,
    '/teaching',
  );
  assert.equal(
    accountCalendarDestination({ source: 'conference', id: 'slot' })?.href,
    '/conferences',
  );
  assert.equal(
    accountCalendarDestination({ source: 'supervision', id: 'block' })?.href,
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

void test('a chosen calendar slot prefills an hour-long appointment', () => {
  assert.deepEqual(appointmentSlot('2026-12-21T09:30'), {
    start: '2026-12-21T09:30',
    end: '2026-12-21T10:30',
  });
  assert.deepEqual(appointmentSlot('2026-12-21T23:30'), {
    start: '2026-12-21T23:30',
    end: '2026-12-22T00:30',
  });
  assert.equal(appointmentSlot(null), undefined);
  assert.equal(appointmentSlot('2026-12-21'), undefined);
  assert.equal(appointmentSlot('2026-02-30T09:00'), undefined);
  assert.equal(appointmentSlot('javascript:alert(1)'), undefined);
});

void test('entries with hosted video are marked online unless cancelled', () => {
  const item = {
    id: 'f1000000-0000-4000-8000-000000000221',
    title: 'Advising',
    source: 'personal' as const,
    state: 'scheduled',
    startsAt: '2026-12-21T18:00:00Z',
    endsAt: '2026-12-21T19:00:00Z',
  };
  assert.equal(
    accountCalendarEntry({ ...item, onlineMeeting: 'appointment' }).status,
    'Online video',
  );
  assert.equal(accountCalendarEntry(item).status, undefined);
  assert.equal(
    accountCalendarEntry({
      ...item,
      state: 'cancelled',
      onlineMeeting: 'appointment',
    }).status,
    'Cancelled',
  );
});
