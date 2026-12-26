import type { AccountSession } from '@becomuna/brentwood/pages';

/** Current session first, then the most recently active. Paging stays on the
 * stable session id; activity time is not a usable cursor. */
export function orderAccountSessions(
  sessions: readonly AccountSession[],
): AccountSession[] {
  return [...sessions].sort((left, right) => {
    if (left.current !== right.current) return left.current ? -1 : 1;
    return right.lastRecordedActivityAt.localeCompare(
      left.lastRecordedActivityAt,
    );
  });
}
