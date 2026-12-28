import type { Database } from '../../foundation/database.js';

/** Upper bound on notices issued in one pass; the next pass goes on. */
const noticeBatch = 500;

/**
 * Raises safety reports and alerts nobody has answered again. It has its own
 * transaction, so no other reminder can hold it back.
 */
export function issueSafeguardingOverdueNotices(database: Database) {
  return database.run({ readOnly: false }, async (sql) => {
    const result = await sql.query<{ issued: number }>(
      'SELECT becomuna_auth.issue_safeguarding_overdue_notices($1) AS issued',
      [noticeBatch],
    );
    return result.rows[0]?.issued ?? 0;
  });
}

/**
 * Raises health updates, support referrals and requests to lift a custody
 * hold that still wait, in a transaction of its own.
 */
export function issueCareOverdueNotices(database: Database) {
  return database.run({ readOnly: false }, async (sql) => {
    const result = await sql.query<{ issued: number }>(
      'SELECT becomuna_auth.issue_care_overdue_notices($1) AS issued',
      [noticeBatch],
    );
    return result.rows[0]?.issued ?? 0;
  });
}
