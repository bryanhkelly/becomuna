import assert from 'node:assert/strict';
import test from 'node:test';
import {
  runFailures,
  verificationFailures,
} from './brentwood-verification.mjs';

const pin = { sourceRevision: 'a'.repeat(40), sha256: 'b'.repeat(64) };
const exception = {
  approvedBy: 'Product owner',
  approvedOn: '2026-12-30',
  reason: 'Checks were paused.',
  ...pin,
};

test('a pin names a CI run or carries an exception for that exact archive', () => {
  assert.deepEqual(verificationFailures({ ...pin, ciRunId: 12 }), []);
  assert.deepEqual(
    verificationFailures({ ...pin, ciRunId: null, exception }),
    [],
  );
  for (const [bad, message] of [
    [{ ciRunId: null }, /not verified/],
    [{}, /invalid CI run id/],
    [{ ciRunId: 'local', exception }, /invalid CI run id/],
    [{ ciRunId: 12, exception }, /both/],
    [{ ciRunId: null, exception: { ...exception, reason: ' ' } }, /reason/],
    [
      { ciRunId: null, exception: { ...exception, approvedBy: undefined } },
      /approvedBy/,
    ],
    [
      { ciRunId: null, exception: { ...exception, approvedOn: 'today' } },
      /approvedOn/,
    ],
    [
      { ciRunId: null, exception: { ...exception, sha256: 'c'.repeat(64) } },
      /different archive/,
    ],
  ])
    assert.match(verificationFailures({ ...pin, ...bad }).join('\n'), message);
});

test('the named run must have succeeded on the pinned revision', () => {
  const named = { ...pin, ciRunId: 12 };
  const run = {
    id: 12,
    head_sha: pin.sourceRevision,
    status: 'completed',
    conclusion: 'success',
  };
  assert.deepEqual(runFailures(named, run), []);
  for (const bad of [
    { id: 13 },
    { head_sha: 'd'.repeat(40) },
    { conclusion: 'failure' },
    { status: 'in_progress', conclusion: null },
  ])
    assert.equal(runFailures(named, { ...run, ...bad }).length, 1);
});
