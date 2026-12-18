import { createDatabase } from './foundation/database.js';
import {
  createActivityMaintenanceRepository,
  runActivityMaintenance,
} from './modules/product-activity/maintenance.js';

/** Daily personal activity retention: deletes observations older than 90 days
 * and sign-in devices unseen for a year. Exit code 1 means the pass failed or
 * a backlog remains for the next run. */
async function run() {
  const environment = process.env;
  const connectionString = environment['ACTIVITY_MAINTENANCE_DATABASE_URL'];
  const databaseName = environment['ACTIVITY_MAINTENANCE_DATABASE_NAME'];
  if (
    environment['BECOMUNA_ACTIVITY_RETENTION_ENABLED'] !== '1' ||
    !connectionString ||
    !databaseName
  ) {
    throw new Error(
      'Activity maintenance is not enabled for an explicit target',
    );
  }
  const batchSize = Number(
    environment['ACTIVITY_MAINTENANCE_BATCH_SIZE'] ?? '500',
  );
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1000) {
    throw new Error('Invalid activity maintenance batch size');
  }
  const database = createDatabase({
    connectionString,
    databaseName,
    runtimeRole: 'becomuna_activity_maintenance_runtime',
    appRole: 'becomuna_activity_maintenance',
    poolMax: 1,
  });
  try {
    const report = await runActivityMaintenance(
      createActivityMaintenanceRepository(database),
      batchSize,
      200,
    );
    process.stdout.write(JSON.stringify(report) + '\n');
    if (report.backlog) process.exitCode = 1;
  } finally {
    await database.close();
  }
}

try {
  await run();
} catch {
  // Do not emit connection strings or raw database errors.
  process.stderr.write('Activity maintenance pass failed.\n');
  process.exitCode = 1;
}
