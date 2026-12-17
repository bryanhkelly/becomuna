import type { Database } from './database.js';

/**
 * Authenticated use advances the sign-in session's last recorded activity,
 * which drives the account session inventory and the managed-device idle
 * limit. Recording runs in its own short write transaction after the
 * request's transaction, so read-only requests stay read-only. A process-local
 * throttle keeps it to one attempt per session per interval; the database
 * function applies the same interval across processes, never waits on a
 * locked session row and cannot revive an ended session.
 *
 * Recording is best effort: a failure never fails the request.
 */
export const sessionActivityIntervalMs = 60_000;
const maxTrackedSessions = 10_000;

const lastAttempt = new Map<string, number>();

export function sessionActivityDue(
  sessionId: string,
  now: number,
  intervalMs = sessionActivityIntervalMs,
): boolean {
  const previous = lastAttempt.get(sessionId);
  if (previous !== undefined && now - previous < intervalMs) return false;
  // Re-insert so iteration order tracks recency for pruning.
  lastAttempt.delete(sessionId);
  lastAttempt.set(sessionId, now);
  while (lastAttempt.size > maxTrackedSessions) {
    const oldest = lastAttempt.keys().next().value;
    if (oldest === undefined) break;
    lastAttempt.delete(oldest);
  }
  return true;
}

export async function recordSessionActivity(
  database: Database,
  session: { sessionId: string; digest: string },
  now = Date.now(),
): Promise<void> {
  if (!sessionActivityDue(session.sessionId, now)) return;
  try {
    await database.run({ readOnly: false }, (sql) =>
      sql.query(
        'SELECT becomuna_auth.record_session_activity($1,$2,$3) AS recorded_at',
        [
          session.sessionId,
          session.digest,
          Math.round(sessionActivityIntervalMs / 1000),
        ],
      ),
    );
  } catch {
    // Best effort; the next request after the interval tries again.
  }
}

/** Test support: forget throttle state. */
export function resetSessionActivityThrottle(): void {
  lastAttempt.clear();
}
