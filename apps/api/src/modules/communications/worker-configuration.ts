/** Explicit target and activation, shared by dispatch and receipt processing. */
export function campaignWorkerTarget(environment: NodeJS.ProcessEnv) {
  const connectionString = environment['COMMUNICATIONS_WORKER_DATABASE_URL'];
  const databaseName = environment['COMMUNICATIONS_WORKER_DATABASE_NAME'];
  if (
    environment['BECOMUNA_COMMUNICATIONS_WORKER_ENABLED'] !== '1' ||
    !connectionString ||
    !databaseName
  ) {
    throw new Error('Communications worker requires an explicit enabled target');
  }
  const limit = Number(environment['COMMUNICATIONS_WORKER_BATCH_SIZE'] ?? '20');
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('Invalid communications batch size');
  }
  return {
    limit,
    database: {
      connectionString,
      databaseName,
      runtimeRole: 'becomuna_communications_worker_runtime',
      appRole: 'becomuna_communications_worker',
      poolMax: 1,
    },
  };
}
