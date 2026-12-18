import assert from 'node:assert/strict';
import test from 'node:test';
import { seriesLabel } from '../src/lib/calendar-series.js';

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
