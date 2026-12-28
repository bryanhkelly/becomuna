import {
  withAttributedPrincipal,
  type Principal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { ApiError, requireMutationReceipt } from '../../foundation/errors.js';

export function withActor<T>(
  database: Database,
  credential: string,
  readOnly: boolean,
  work: (sql: Sql, principal: Principal) => Promise<T>,
) {
  return withAttributedPrincipal(database, credential, readOnly, work);
}

/** Runs a study group command and requires its receipt. */
export async function command(
  sql: Sql,
  statement: string,
  values: readonly unknown[],
  expectedId: string,
) {
  const result = await sql.query<{ id: string }>(statement, values);
  return requireMutationReceipt(result.rows[0]?.id, expectedId, {
    failure: new ApiError(
      503,
      'unavailable',
      'Study group receipt unavailable.',
    ),
  });
}
