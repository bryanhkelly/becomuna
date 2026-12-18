import assert from 'node:assert/strict';
import test from 'node:test';
import {
  seriesLabel,
  workspaceCalendarRange,
} from '../src/lib/calendar-series.js';

void test('workspace calendar ranges stay within the server bound', () => {
  const now = Date.parse('2026-12-18T10:15:42.123Z');
  const upcoming = workspaceCalendarRange('upcoming', now);
  assert.equal(upcoming.startsAt, '2026-12-18T10:15:00.000Z');
  assert.equal(upcoming.endsAt, '2027-03-20T10:15:00.000Z');
  const all = workspaceCalendarRange('all', now);
  assert.equal(all.startsAt, '2026-09-17T10:15:00.000Z');
  assert.ok(
    Date.parse(all.endsAt) - Date.parse(all.startsAt) <= 186 * 86400000,
  );
});

void test('series label names the cadence and the position', () => {
  assert.equal(
    seriesLabel({ frequency: 'weekly', interval: 1, count: 10, sequence: 3 }),
    'Every week, appointment 3 of 10',
  );
  assert.equal(
    seriesLabel({ frequency: 'monthly', interval: 2, count: 6, sequence: 1 }),
    'Every 2 months, appointment 1 of 6',
  );
});
