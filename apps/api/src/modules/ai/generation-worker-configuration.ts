/** Explicit restricted target; configuration alone does not execute jobs. */
export function generationWorkerTarget(environment: NodeJS.ProcessEnv) {
  const connectionString = environment['GENERATION_WORKER_DATABASE_URL'];
  const databaseName = environment['GENERATION_WORKER_DATABASE_NAME'];
  if (
    environment['BECOMUNA_GENERATION_WORKER_ENABLED'] !== '1' ||
    !connectionString ||
    !databaseName
  ) {
    throw new Error('An explicit generation worker target is required');
  }
  return {
    connectionString,
    databaseName,
    runtimeRole: 'becomuna_generation_worker_runtime',
    appRole: 'becomuna_generation_worker',
    poolMax: 1,
  };
}
