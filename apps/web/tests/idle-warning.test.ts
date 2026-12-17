import assert from 'node:assert/strict';
import test from 'node:test';
import { planIdleWarning } from '../src/lib/idle-warning.js';

const now = Date.parse('2026-12-17T12:00:00.000Z');
const at = (offsetMs: number) => new Date(now + offsetMs).toISOString();

void test('sessions without an idle limit never warn', () => {
  assert.deepEqual(planIdleWarning(null, now), { kind: 'none' });
  assert.deepEqual(planIdleWarning('not a date', now), { kind: 'none' });
});

void test('waits until the warning window, then counts down, then ends', () => {
  assert.deepEqual(planIdleWarning(at(10 * 60_000), now, 120_000), {
    kind: 'waiting',
    warnInMs: 8 * 60_000,
  });
  assert.deepEqual(planIdleWarning(at(90_000), now, 120_000), {
    kind: 'warning',
    remainingMs: 90_000,
  });
  assert.deepEqual(planIdleWarning(at(0), now), { kind: 'ended' });
  assert.deepEqual(planIdleWarning(at(-1), now), { kind: 'ended' });
});
