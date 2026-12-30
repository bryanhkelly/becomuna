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

/** Whether 0252, which gives a participation policy its text, is applied. */
export async function policyTextAvailable(sql: Sql): Promise<boolean> {
  const installed = await sql.query<{ available: boolean }>(
    "SELECT to_regprocedure('becomuna_auth.decide_study_group_participation(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text)') IS NOT NULL AS available",
  );
  return installed.rows[0]?.available === true;
}

export async function requirePolicyText(sql: Sql): Promise<void> {
  if (!(await policyTextAvailable(sql)))
    throw new ApiError(
      503,
      'unavailable',
      'Study group policies are being updated. Try again soon.',
    );
}
