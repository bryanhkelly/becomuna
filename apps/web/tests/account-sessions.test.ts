import assert from 'node:assert/strict';
import test from 'node:test';
import { orderAccountSessions } from '../src/lib/account-sessions.js';

const session = (
  id: string,
  lastRecordedActivityAt: string,
  current = false,
) => ({
  id,
  authenticationMethod: 'password',
  authenticatedAt: '2026-12-01T00:00:00.000Z',
  lastRecordedActivityAt,
  expiresAt: '2026-12-31T00:00:00.000Z',
  current,
  managedDevice: false,
  sharedDevice: false,
});

void test('current session first, then most recently active', () => {
  const ordered = orderAccountSessions([
    session('a', '2026-12-10T00:00:00.000Z'),
    session('b', '2026-12-16T00:00:00.000Z'),
    session('c', '2026-12-01T00:00:00.000Z', true),
    session('d', '2026-12-12T00:00:00.000Z'),
  ]);
  assert.deepEqual(
    ordered.map((item) => item.id),
    ['c', 'b', 'd', 'a'],
  );
});
