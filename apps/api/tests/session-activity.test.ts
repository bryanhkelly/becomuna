import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from '../src/foundation/database.js';
import {
  recordSessionActivity,
  resetSessionActivityThrottle,
  sessionActivityIntervalMs,
} from '../src/foundation/session-activity.js';

function fakeDatabase(fail = false) {
  const calls: { readOnly: boolean; text: string; values: unknown[] }[] = [];
  const database: Database = {
    run(options, work) {
      if (fail) return Promise.reject(new Error('unavailable'));
      return work({
        query(text, values = []) {
          calls.push({ readOnly: options.readOnly, text, values: [...values] });
          return Promise.resolve({ rows: [] } as never);
        },
      });
    },
    readiness: () => Promise.resolve({ ok: true }),
    close: () => Promise.resolve(),
  };
  return { database, calls };
}

const session = { sessionId: 'session-a', digest: 'digest-a' };

void test('records once per session per interval in a write transaction', async () => {
  resetSessionActivityThrottle();
  const { database, calls } = fakeDatabase();
  await recordSessionActivity(database, session, 1_000);
  await recordSessionActivity(
    database,
    session,
    1_000 + sessionActivityIntervalMs - 1,
  );
  await recordSessionActivity(
    database,
    { ...session, sessionId: 'session-b' },
    1_500,
  );
  await recordSessionActivity(
    database,
    session,
    1_000 + sessionActivityIntervalMs,
  );
  assert.deepEqual(
    calls.map((call) => [call.readOnly, call.values[0]]),
    [
      [false, 'session-a'],
      [false, 'session-b'],
      [false, 'session-a'],
    ],
  );
  assert.match(calls[0]?.text ?? '', /record_session_activity/);
  assert.deepEqual(calls[0]?.values, ['session-a', 'digest-a', 60]);
});

void test('a recording failure never fails the caller', async () => {
  resetSessionActivityThrottle();
  const { database } = fakeDatabase(true);
  await assert.doesNotReject(recordSessionActivity(database, session, 5_000));
});
