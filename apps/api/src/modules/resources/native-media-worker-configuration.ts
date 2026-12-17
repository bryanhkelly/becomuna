/** Explicit isolated callback worker target; never fall back to app credentials. */
export function nativeMediaWorkerTarget(environment: NodeJS.ProcessEnv) {
  const connectionString = environment['LIVEKIT_RECEIPT_DATABASE_URL'];
  const databaseName = environment['LIVEKIT_RECEIPT_DATABASE_NAME'];
  if (
    environment['BECOMUNA_LIVEKIT_RECEIPTS_ENABLED'] !== '1' ||
    !connectionString ||
    !databaseName
  ) {
    throw new Error(
      'An explicit native media receipt worker target is required',
    );
  }
  return {
    connectionString,
    databaseName,
    runtimeRole: 'becomuna_realtime_worker_runtime',
    appRole: 'becomuna_realtime_worker',
    poolMax: 2,
  };
}
