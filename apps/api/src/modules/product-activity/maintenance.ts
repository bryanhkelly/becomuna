import type { Database } from '../../foundation/database.js';

export interface ActivityMaintenanceRepository {
  /** Deletes up to `limit` expired activity observations; returns the count. */
  pruneActivity(limit: number): Promise<number>;
  /** Deletes up to `limit` sign-in devices not seen for a year. */
  pruneSignInDevices(limit: number): Promise<number>;
}

export interface ActivityMaintenanceReport {
  activityRemoved: number;
  devicesRemoved: number;
  /** True when the round limit stopped the pass before the backlog cleared. */
  backlog: boolean;
}

/** Daily retention pass. Each round is its own short transaction, so a large
 * backlog never holds locks for long; the next run continues it. */
export async function runActivityMaintenance(
  repository: ActivityMaintenanceRepository,
  batchSize: number,
  maxRounds: number,
): Promise<ActivityMaintenanceReport> {
  const report = { activityRemoved: 0, devicesRemoved: 0, backlog: false };
  let activityDone = false;
  let devicesDone = false;
  for (let round = 0; round < maxRounds; round += 1) {
    if (!activityDone) {
      const removed = await repository.pruneActivity(batchSize);
      report.activityRemoved += removed;
      activityDone = removed < batchSize;
    }
    if (!devicesDone) {
      const removed = await repository.pruneSignInDevices(batchSize);
      report.devicesRemoved += removed;
      devicesDone = removed < batchSize;
    }
    if (activityDone && devicesDone) return report;
  }
  report.backlog = true;
  return report;
}

/** Uses a dedicated maintenance connection that may only prune. */
export function createActivityMaintenanceRepository(
  database: Database,
): ActivityMaintenanceRepository {
  const prune = (fn: string, limit: number) =>
    database.run({ readOnly: false }, async (sql) => {
      const result = await sql.query<{ removed: number }>(
        `SELECT becomuna_auth.${fn}($1) AS removed`,
        [limit],
      );
      return result.rows[0]?.removed ?? 0;
    });
  return {
    pruneActivity: (limit) => prune('prune_expired_product_activity', limit),
    pruneSignInDevices: (limit) => prune('prune_stale_sign_in_devices', limit),
  };
}
