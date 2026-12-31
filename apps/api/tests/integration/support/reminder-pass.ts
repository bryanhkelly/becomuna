import assert from 'node:assert/strict';
import { createDatabase } from '../../../src/foundation/database.js';
import { runReminderPass } from '../../../src/modules/communications/dispatch-pass.js';
import { RUNTIME_PASSWORD, type DisposableApi } from './disposable-api.js';

/** The worker's own login. The API login must never hold the worker's role. */
const WORKER_LOGIN = 'becomuna_communications_worker_runtime';

/**
 * Runs the scheduled pass that issues reminders and records missing work, as
 * its worker does. Every job of the pass has to succeed.
 */
export async function runScheduledReminders(
  database: Pick<DisposableApi['database'], 'name' | 'runtimeUrl' | 'admin'>,
): Promise<void> {
  database.admin(
    `DO $$ BEGIN
       CREATE ROLE ${WORKER_LOGIN} LOGIN PASSWORD '${RUNTIME_PASSWORD}'
         NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
     EXCEPTION WHEN duplicate_object THEN
       ALTER ROLE ${WORKER_LOGIN} PASSWORD '${RUNTIME_PASSWORD}';
     END $$;
     GRANT becomuna_communications_worker TO ${WORKER_LOGIN};
     GRANT CONNECT ON DATABASE ${database.name} TO ${WORKER_LOGIN};`,
  );
  const url = new URL(database.runtimeUrl);
  url.username = WORKER_LOGIN;
  url.password = RUNTIME_PASSWORD;
  const worker = createDatabase({
    connectionString: url.toString(),
    databaseName: database.name,
    runtimeRole: WORKER_LOGIN,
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
