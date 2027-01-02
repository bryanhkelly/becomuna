import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accountCalendarDestination,
  accountCalendarEntry,
  appointmentSlot,
  calendarTimeErrors,
  defaultAppointmentStart,
  accountCalendarSourceLabel,
  orderPersonalCalendar,
  personalCalendarMonth,
} from '../src/lib/personal-calendar.js';

void test('calendar month rolls across the year in local time', () => {
  const range = personalCalendarMonth('2026-12-15');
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
    accountCalendarDestination({
      source: 'conference',
      id: 'event',
      sourceId: 'series-1',
      startsAt: '2026-12-31T17:00:00.000Z',
    })?.href,
    '/conferences?at=2026-12-31T17%3A00%3A00.000Z&series=series-1',
  );
  assert.equal(
    accountCalendarDestination({
      source: 'due',
      id: 'assignment-1',
      sourceId: 'class-1',
    })?.href,
    '/learning/classes/class-1?view=assignments&assignment=assignment-1',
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

void test('calendar times refuse a past start and an end that is not after it', () => {
  assert.equal(
    calendarTimeErrors('2020-01-01T09:00', '2020-01-01T10:00').start,
    'Choose a start that is still ahead.',
  );
  assert.equal(
    calendarTimeErrors(
      '2020-01-01T09:00',
      '2020-01-01T10:00',
      '2020-01-01T09:00',
    ).start,
    undefined,
  );
  assert.equal(
    calendarTimeErrors('2099-01-01T10:00', '2099-01-01T09:00').end,
    'Choose an end after the start.',
  );
  assert.deepEqual(
    calendarTimeErrors('2099-01-01T09:00', '2099-01-01T10:00'),
    {},
  );
  // The start field checks itself without an end.
  assert.equal(calendarTimeErrors('2099-01-01T09:00').start, undefined);
  // No day follows this one, and the form must say so rather than stop.
  for (const zone of ['UTC', 'America/Los_Angeles', 'Asia/Tokyo'])
    assert.deepEqual(
      calendarTimeErrors(
        '2099-01-01T09:00',
        '9999-12-31T23:59',
        undefined,
        zone,
      ),
      { end: 'Choose an end after the start.' },
    );
});

void test('a future calendar day starts a new appointment at 9:00', () => {
  assert.equal(
    defaultAppointmentStart('2099-06-15', new Date('2099-06-01T15:00:00')),
    '2099-06-15T09:00',
  );
  assert.equal(
    defaultAppointmentStart('2099-06-01', new Date(2099, 5, 1, 10, 15)),
    '2099-06-01T11:00',
  );
  assert.equal(
    defaultAppointmentStart('2099-05-31', new Date(2099, 5, 1, 10, 15)),
    undefined,
  );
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
