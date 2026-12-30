import {
  withAttributedPrincipal as withActor,
  type Principal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { requireMutationRowReceipt } from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';

/** Calls to governed functions that return one JSON value or one record id. */
export function governedCalls(database: Database) {
  /** Reads one JSON value a governed function returns. */
  const read = <T>(credential: string, call: string, values: unknown[]) =>
    withActor(database, credential, true, async (sql) => {
      const result = await sql.query<{ value: T }>(
        `SELECT becomuna_auth.${call} AS value`,
        values,
      );
      return result.rows[0]!.value;
    });
  /** Runs one command and proves it answered for the record it was given. */
  const run = async (
    sql: Sql,
    principal: Principal,
    call: string,
    id: string,
    values: unknown[],
  ) => {
    const result = await sql.query<{ id: string }>(
      `SELECT becomuna_auth.${call} AS id`,
      [principal.sessionId, principal.digest, ...values],
    );
    requireMutationRowReceipt(result.rows, id, (row) => row.id);
    return id;
  };
  const create = (
    credential: string,
    kind: string,
    about: string,
    key: string,
    call: string,
    values: (id: string) => unknown[],
  ) =>
    withActor(database, credential, false, (sql, principal) => {
      const id = deterministicId([kind, principal.actorPersonId, about, key]);
      return run(sql, principal, call, id, values(id));
    });
  const change = (
    credential: string,
    call: string,
    id: string,
    values: unknown[],
  ) =>
    withActor(database, credential, false, (sql, principal) =>
      run(sql, principal, call, id, values),
    );
  return { read, create, change };
}
