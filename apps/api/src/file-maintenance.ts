import { createDatabase } from './foundation/database.js';
import { loadFileStorage } from './modules/files/configuration.js';
import { createAbandonedUploadRepository } from './modules/files/maintenance-repository.js';
import { reconcileAbandonedUploads } from './modules/files/reconciliation.js';

async function run() {
  const environment = process.env;
  const connectionString = environment['FILE_MAINTENANCE_DATABASE_URL'];
  const databaseName = environment['FILE_MAINTENANCE_DATABASE_NAME'];
  if (
    environment['BECOMUNA_FILE_CLEANUP_ENABLED'] !== '1' ||
    !connectionString ||
    !databaseName
  ) {
    throw new Error('File maintenance is not enabled for an explicit target');
  }
  const storage = loadFileStorage(environment);
  if (!storage) throw new Error('Private storage is unavailable');
  const limit = Number(environment['FILE_MAINTENANCE_BATCH_SIZE'] ?? '10');
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('Invalid cleanup batch size');
  }
  const database = createDatabase({
    connectionString,
    databaseName,
    runtimeRole: 'becomuna_file_maintenance_runtime',
    appRole: 'becomuna_file_maintenance',
    poolMax: 1,
  });
  try {
    const result = await reconcileAbandonedUploads(
      createAbandonedUploadRepository(database),
      storage,
      limit,
    );
    process.stdout.write(JSON.stringify(result) + '\n');
    if (result.deferred > 0) process.exitCode = 1;
  } finally {
    await database.close();
  }
}

try {
  await run();
} catch {
  // Do not emit provider URLs, credentials or raw connection errors.
  process.stderr.write('File maintenance pass failed.\n');
  process.exitCode = 1;
}
