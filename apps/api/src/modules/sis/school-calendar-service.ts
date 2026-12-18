import {
  requireOperationWorkspace,
  withSessionPrincipal,
  withWorkspacePrincipal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import {
  ApiError,
  requireVisibleResult as one,
} from '../../foundation/errors.js';
import { instant } from '../../foundation/http.js';

type ClosureKind = 'holiday' | 'weather' | 'staff_day' | 'other';

interface SchoolCalendarRow {
  record_id: string;
  parent_id: string | null;
  record_kind: 'year' | 'term' | 'grading_period' | 'closure';
  name: string;
  closure_kind: ClosureKind | null;
  starts_on: string;
  ends_on: string;
  cancelled_sessions: number | null;
  withdrawn_at: Date | null;
}

const dayMs = 24 * 60 * 60 * 1000;

function isoDate(value: string | Date): string {
  return typeof value === 'string'
    ? value.slice(0, 10)
    : value.toISOString().slice(0, 10);
}

/** A date range of at most 800 days, as the database read allows. */
export function validateSchoolCalendarRange(from: string, to: string) {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end < start ||
    end - start > 800 * dayMs
  ) {
    throw new ApiError(
      400,
      'invalid_request',
      'Choose a school calendar range of up to 800 days.',
    );
  }
}

/** One closure covers at most 31 days. */
export function validateClosureDates(startsOn: string, endsOn: string) {
  const start = Date.parse(`${startsOn}T00:00:00Z`);
  const end = Date.parse(`${endsOn}T00:00:00Z`);
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end < start ||
    end - start > 30 * dayMs
  ) {
    throw new ApiError(
      400,
      'invalid_request',
      'A closure ends on or after its first day and covers at most 31 days.',
    );
  }
}

function schoolCalendar(
  sql: Sql,
  input: { operationId: string; from: string; to: string },
) {
  return sql.query<SchoolCalendarRow>(
    `SELECT record_id, parent_id, record_kind, name, closure_kind,
       starts_on::text AS starts_on, ends_on::text AS ends_on,
       cancelled_sessions, withdrawn_at
     FROM becomuna_auth.operation_school_calendar($1, $2::date, $3::date)`,
    [input.operationId, input.from, input.to],
  );
}

export function createSchoolCalendarService(database: Database) {
  return {
    schoolCalendar(
      credential: string,
      query: { operationId: string; from: string; to: string },
    ) {
      validateSchoolCalendarRange(query.from, query.to);
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperationWorkspace(principal, query.operationId);
          const rows = await schoolCalendar(sql, query);
          return {
            items: rows.rows.map((row) => ({
              id: row.record_id,
              parentId: row.parent_id,
              kind: row.record_kind,
              name: row.name,
              closureKind: row.closure_kind,
              startsOn: isoDate(row.starts_on),
              endsOn: isoDate(row.ends_on),
              cancelledSessions: row.cancelled_sessions,
              withdrawnAt: instant(row.withdrawn_at),
            })),
            nextCursor: null,
          };
        },
      );
    },
    declareClosure(
      credential: string,
      closureId: string,
      body: {
        operationId: string;
        name: string;
        kind: ClosureKind;
        startsOn: string;
        endsOn: string;
        timezone: string;
      },
    ) {
      validateClosureDates(body.startsOn, body.endsOn);
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperationWorkspace(principal, body.operationId);
          const rows = await sql.query<{
            closure_id: string;
            event_id: string;
            cancelled_sessions: number;
          }>(
            `SELECT closure_id, event_id, cancelled_sessions
             FROM becomuna_auth.declare_operation_closure(
               $1, $2, $3, $4, $5, $6, $7::date, $8::date, $9)`,
            [
              principal.sessionId,
              principal.digest,
              body.operationId,
              closureId,
              body.name,
              body.kind,
              body.startsOn,
              body.endsOn,
              body.timezone,
            ],
          );
          const row = one(rows.rows);
          return {
            closureId: row.closure_id,
            cancelledSessions: row.cancelled_sessions,
          };
        },
      );
    },
    withdrawClosure(credential: string, closureId: string) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const rows = await sql.query<{ withdrawn_at: Date }>(
            `SELECT becomuna_auth.withdraw_operation_closure($1, $2, $3)
               AS withdrawn_at`,
            [principal.sessionId, principal.digest, closureId],
          );
          return {
            closureId,
            withdrawnAt: one(rows.rows).withdrawn_at.toISOString(),
          };
        },
      );
    },
  };
}
