import assert from 'node:assert/strict';
import test from 'node:test';
import {
  orderPersonalCalendar,
  personalCalendarMonth,
} from '../src/lib/personal-calendar.js';

void test('calendar month rolls across the year in local time', () => {
  const range = personalCalendarMonth(2026, 11);
  assert.equal(range.startsAt, new Date(2026, 11, 1).toISOString());
  assert.equal(range.endsAt, new Date(2027, 0, 1).toISOString());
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
