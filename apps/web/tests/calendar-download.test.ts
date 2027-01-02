import assert from 'node:assert/strict';
import test from 'node:test';
import { exportCalendar } from '@becomuna/sdk';
import {
  calendarFileName,
  calendarOccurrence,
} from '../src/lib/calendar-download.js';

void test('calendar file names are safe slugs', () => {
  assert.equal(
    calendarFileName('Family Night: Games & Snacks!'),
    'family-night-games-snacks.ics',
  );
  assert.equal(calendarFileName('../../'), 'calendar.ics');
});

void test('event records export as RFC 5545 occurrences', () => {
  const occurrence = calendarOccurrence({
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Open house',
    startsAt: '2027-01-05T17:00:00.000Z',
    endsAt: '2027-01-05T19:00:00.000Z',
    state: 'in_progress',
  });
  assert.equal(occurrence.state, 'scheduled');
  const ics = exportCalendar({
    occurrences: [
      occurrence,
      calendarOccurrence({
        id: '22222222-2222-4222-8222-222222222222',
        title: 'Cancelled meetup',
        startsAt: '2027-01-06T17:00:00.000Z',
        endsAt: '2027-01-06T18:00:00.000Z',
        state: 'cancelled',
      }),
    ],
    generatedAt: new Date('2027-01-01T00:00:00.000Z'),
  });
  assert.match(ics, /DTSTART:20270105T170000Z/);
  assert.match(ics, /STATUS:CANCELLED/);
});

void test('an institutional event uses the occurrence ID in calendar exports', () => {
  const occurrence = calendarOccurrence({
    id: '11111111-1111-4111-8111-111111111111',
    calendarEventId: '22222222-2222-4222-8222-222222222222',
    title: 'Open house',
    startsAt: '2027-01-05T17:00:00.000Z',
    endsAt: '2027-01-05T19:00:00.000Z',
    state: 'scheduled',
  });
  const ics = exportCalendar({
    occurrences: [occurrence],
    generatedAt: new Date('2027-01-01T00:00:00.000Z'),
  });
  assert.match(ics, /UID:22222222-2222-4222-8222-222222222222@becomuna/);
  assert.doesNotMatch(ics, /11111111-1111-4111-8111-111111111111/);
});
