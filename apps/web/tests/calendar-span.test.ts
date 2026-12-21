import assert from 'node:assert/strict';
import test from 'node:test';
import { findCalendarEntry } from '../src/lib/calendar-navigation.js';
import { multiDaySpan } from '../src/lib/calendar-span.js';

const zone = 'America/Los_Angeles';

void test('an event within one day has no span', () => {
  assert.equal(
    multiDaySpan('2026-12-09T22:00:00Z', '2026-12-09T22:30:00Z', zone),
    undefined,
  );
  assert.equal(
    multiDaySpan('2026-12-09T22:00:00Z', '2026-12-09T22:00:00Z', zone),
    undefined,
  );
});

void test('a multi-day event names its last day and both dates', () => {
  // The product owner's appointment: Dec 6 2:09 PM to Dec 16 2:09 PM Pacific.
  const span = multiDaySpan(
    '2026-12-06T22:09:00Z',
    '2026-12-16T22:09:00Z',
    zone,
  );
  assert.equal(span?.endDate, '2026-12-16');
  assert.match(span?.timeLabel ?? '', /Dec 6.*–.*Dec 16/);
  // An organization event from 4:25 PM to 4:25 PM the next day.
  assert.equal(
    multiDaySpan('2026-12-29T00:25:00Z', '2026-12-30T00:25:00Z', zone)?.endDate,
    '2026-12-29',
  );
});

void test('an event ending at midnight ends the day before', () => {
  assert.equal(
    multiDaySpan('2026-12-21T08:00:00Z', '2026-12-23T08:00:00Z', zone)?.endDate,
    '2026-12-22',
  );
  assert.equal(
    multiDaySpan('2026-12-21T08:00:00Z', '2026-12-22T08:00:00Z', zone),
    undefined,
  );
});

void test('either address of an organization event opens the copy the calendar kept', () => {
  const entries = [
    {
      id: 'organization:3547de91-6383-430e-a760-08ba4dc4465c',
      date: '2026-12-28',
    },
    { id: 'personal:a2aa210c-c065-4b74-96ff-39f85a8a5840', date: '2026-12-06' },
  ];
  assert.equal(
    findCalendarEntry(
      entries,
      'event:3547de91-6383-430e-a760-08ba4dc4465c',
      '2026-12-28',
    )?.id,
    'organization:3547de91-6383-430e-a760-08ba4dc4465c',
  );
  assert.equal(
    findCalendarEntry(
      entries,
      'personal:a2aa210c-c065-4b74-96ff-39f85a8a5840',
      '2026-12-06',
    )?.id,
    'personal:a2aa210c-c065-4b74-96ff-39f85a8a5840',
  );
  assert.equal(
    findCalendarEntry(entries, 'event:missing', '2026-12-06'),
    undefined,
  );
});
