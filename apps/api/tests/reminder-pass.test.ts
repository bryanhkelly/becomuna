import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Database } from '../src/foundation/database.js';
import {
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
          return Promise.resolve({ rows: [{ issued: 1 }] });
        },
      });
    },
  } as unknown as Database;
  const result = await runReminderPass(database);
  assert.equal(transactions, 6);
  assert.equal(result.failures.length, 1);
  assert.equal(result.reminders, 3);
  assert.ok(
    calls.some((statement) =>
      statement.includes('issue_site_compliance_reminders'),
    ),
  );
  await assert.rejects(runDispatchPass(database, { limit: 20 }));
  assert.equal(transactions, 12);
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
