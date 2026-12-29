import assert from 'node:assert/strict';
import test from 'node:test';
import { nextRefreshDelay } from '../src/lib/refresh-timing.js';

void test('refreshes at the next meeting boundary without exceeding its polling interval', () => {
  assert.equal(nextRefreshDelay(100, 10000, [50, 200, 300]), 100);
  assert.equal(nextRefreshDelay(100, 10000, [100, 50, NaN]), 10000);
  assert.equal(nextRefreshDelay(100, 10000, [50000]), 10000);
});
