import type { Sql } from './database.js';

/** Whether the database has a function a newer migration adds, for a release
 * that goes out before its migration. */
export async function hasDatabaseFunction(sql: Sql, signature: string) {
  const { rows } = await sql.query<{ available: boolean }>(
    'SELECT to_regprocedure($1) IS NOT NULL AS available',
    [signature],
  );
  return rows[0]?.available === true;
}
