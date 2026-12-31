import type { Sql } from './database.js';
import { hasDatabaseFunction } from './installed-function.js';

/** The clock each award's dates are read on: the school's own, so the day is
 * the same on the certificate, its public page and in the wallet. Empty on a
 * database without the first-program migration. */
export async function awardTimeZones(
  sql: Sql,
  issuanceIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (!issuanceIds.length || !(await installed(sql))) return new Map();
  const { rows } = await sql.query<{ issuance_id: string; time_zone: string }>(
    'SELECT * FROM becomuna_auth.award_time_zones($1::uuid[])',
    [issuanceIds],
  );
  return new Map(rows.map((row) => [row.issuance_id, row.time_zone]));
}

/** The same for the one award whose own code somebody holds. */
export async function awardTimeZoneByCode(sql: Sql, code: string) {
  if (!(await installed(sql))) return null;
  const { rows } = await sql.query<{ time_zone: string }>(
    "SELECT time_zone FROM becomuna_auth.award_time_zones('{}'::uuid[], $1)",
    [code],
  );
  return rows[0]?.time_zone ?? null;
}

const installed = (sql: Sql) =>
  hasDatabaseFunction(sql, 'becomuna_auth.award_time_zones(uuid[],text)');
