import assert from 'node:assert/strict';
import { createDatabase } from '../../../src/foundation/database.js';
import { runReminderPass } from '../../../src/modules/communications/dispatch-pass.js';
import type { DisposableApi } from './disposable-api.js';

/**
 * Runs the scheduled pass that issues reminders and records missing work, with
 * the role its worker runs with. Every job of the pass has to succeed.
 */
export async function runScheduledReminders(
  database: DisposableApi['database'],
): Promise<void> {
  // The API login takes this role for the pass.
  database.admin(
    `GRANT becomuna_communications_worker TO becomuna_api_runtime WITH INHERIT FALSE, SET TRUE`,
  );
  const url = new URL(database.runtimeUrl);
  const worker = createDatabase({
    connectionString: database.runtimeUrl,
    databaseName: url.pathname.slice(1),
    runtimeRole: decodeURIComponent(url.username),
    appRole: 'becomuna_communications_worker',
    poolMax: 1,
  });
  try {
    const { failures } = await runReminderPass(worker);
    assert.deepEqual(failures, []);
  } finally {
    await worker.close();
    // Migrations refuse a login that keeps this role.
    database.admin(
      `REVOKE becomuna_communications_worker FROM becomuna_api_runtime`,
    );
  }
}
