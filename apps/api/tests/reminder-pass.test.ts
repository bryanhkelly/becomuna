import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Database } from '../src/foundation/database.js';
import {
  communicationsLaneFailures,
  runReminderPass,
  runDispatchPass,
} from '../src/modules/communications/dispatch-pass.js';
import { apiReminderEnabled } from '../src/modules/communications/email-loop.js';
import { loadConfig } from '../src/config.js';

void test('independent reminder transactions continue after a failure without an email provider', async () => {
  const calls: string[] = [];
  let transactions = 0;
  const database = {
    run: async (
      _options: unknown,
      work: (sql: unknown) => Promise<unknown>,
    ) => {
      transactions++;
      return work({
        query: (statement: string) => {
          calls.push(statement);
          if (statement.includes('issue_assignment_due_reminders'))
            return Promise.reject(new Error('unavailable'));
          return Promise.resolve({ rows: [{ issued: 1, available: true }] });
        },
      });
    },
  } as unknown as Database;
  const result = await runReminderPass(database);
  assert.equal(transactions, 10);
  assert.equal(result.failures.length, 1);
  assert.equal(result.reminders, 7);
  assert.ok(
    calls.some((statement) =>
      statement.includes('issue_site_compliance_reminders'),
    ),
  );
  await assert.rejects(runDispatchPass(database, { limit: 20 }), {
    message: 'Communications lanes failed: assignment reminders',
  });
  assert.equal(transactions, 20);
});
void test('production reminders are provider-independent and development is opt-in', () => {
  const env = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgres://runtime@localhost/becomuna_test',
  };
  assert.ok(apiReminderEnabled(loadConfig(env), env));
  assert.equal(
    apiReminderEnabled(loadConfig(env), {
      ...env,
      BECOMUNA_REMINDER_DISPATCH: 'off',
    }),
    false,
  );
  assert.equal(
    apiReminderEnabled(loadConfig({ ...env, NODE_ENV: 'development' }), {}),
    false,
  );
});

void test('a campaign database failure is named and other email still goes out', async () => {
  const sent: string[] = [];
  const claimed: string[] = [];
  const database = {
    run: (_options: unknown, work: (sql: unknown) => Promise<unknown>) =>
      work({
        query: (statement: string) => {
          claimed.push(statement);
          return statement.includes('campaign')
            ? Promise.reject(
                Object.assign(new Error('permission denied'), {
                  code: '42501',
                }),
              )
            : Promise.resolve({ rows: [] });
        },
      }),
  } as unknown as Database;
  const failure: unknown = await runDispatchPass(database, {
    limit: 1,
    reminders: false,
    origin: 'https://app.example.test',
    notifications: {
      sender: 'notices@example.test',
      origin: 'https://app.example.test',
    },
    provider: {
      name: 'test',
      send: (message) => {
        sent.push(message.deliveryId);
        return Promise.resolve({
          state: 'accepted',
          provider: 'test',
          reference: 'r',
          retryable: false,
          stopBatch: false,
        });
      },
    },
  }).then(
    () => undefined,
    (error: unknown) => error,
  );
  const lanes = communicationsLaneFailures(failure);
  assert.deepEqual(
    lanes.map(({ lane }) => lane),
    ['campaign email'],
  );
  assert.partialDeepStrictEqual(lanes[0]?.err, { sqlState: '42501' });
  assert.ok(
    claimed.some((statement) => statement.includes('notification')),
    'notification email had its turn',
  );
  assert.deepEqual(sent, []);
});
