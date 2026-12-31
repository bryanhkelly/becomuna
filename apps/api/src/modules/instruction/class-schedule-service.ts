import type { QueryResultRow } from 'pg';
import {
  requireAttributedWorkspace,
  withSessionPrincipal,
  type Principal,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';

type Sql = Parameters<Parameters<typeof withSessionPrincipal>[3]>[0];

export function requireOperationScope(
  principal: Principal,
  permission: string,
) {
  requireAttributedWorkspace(principal);
  const workspace = principal.workspace;
  if (
    workspace.state !== 'resolved' ||
    !workspace.organizationId ||
    !workspace.operationId ||
    !workspace.operationIds.includes(workspace.operationId) ||
    !workspace.capabilities.includes(permission)
  ) {
    throw new ApiError(
      403,
      'context_required',
      'An authorized operation workspace is required.',
    );
  }
  return {
    sessionId: principal.sessionId,
    digest: principal.digest,
    organizationId: workspace.organizationId,
    operationId: workspace.operationId,
  };
}

export function requireAdministrativeScope(principal: Principal) {
  return requireOperationScope(principal, 'write_catalog');
}

export interface ClashRow extends QueryResultRow {
  clash_key: string;
  kind: 'staff' | 'closure';
  person_name: string | null;
  title: string | null;
  starts_at: Date | null;
  ends_at: Date | null;
  time_zone: string | null;
}

export const clashItem = (row: ClashRow) => ({
  key: row.clash_key,
  kind: row.kind,
  personName: row.person_name,
  title: row.title,
  startsAt: row.starts_at?.toISOString() ?? null,
  endsAt: row.ends_at?.toISOString() ?? null,
  timezone: row.time_zone,
});

type Problem =
  | 'class_closed'
  | 'outside_class'
  | 'already_scheduled'
  | 'no_teacher'
  | 'no_such_time';

interface PatternDateRow extends QueryResultRow {
  occurs_on: string;
  starts_at: Date;
  ends_at: Date;
  problem: Problem | null;
  clashes: (Omit<ClashRow, 'starts_at' | 'ends_at'> & {
    starts_at: string | null;
    ends_at: string | null;
  })[];
}

interface PatternTimes {
  firstDate: string;
  lastDate: string;
  startTime: string;
  endTime: string;
  timezone: string;
}
type PatternQuery = PatternTimes & { weekdays: string };
type PatternBody = PatternTimes & {
  weekdays: number[];
  calendarId: string;
  title: string;
  skipDates?: string[];
  acceptedClashes?: string[];
};

/** A class of the selected operation that the caller may schedule. */
export async function requireSchedulableClass(
  sql: Sql,
  principal: Principal,
  classId: string,
) {
  requireAttributedWorkspace(principal);
  const { rows } = await sql.query<{ operation_id: string }>(
    'SELECT operation_id FROM becomuna_auth.schedulable_class($1)',
    [classId],
  );
  const { workspace } = principal;
  if (
    !rows[0] ||
    workspace.state !== 'resolved' ||
    workspace.operationId !== rows[0].operation_id
  )
    throw new ApiError(404, 'not_found', 'The resource was not found.');
}

export function createClassScheduleService(database: Database) {
  return {
    check(
      credential: string,
      classId: string,
      query: { startsAt: string; endsAt: string; occurrenceId?: string },
    ) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireSchedulableClass(sql, principal, classId);
          const { rows } = await sql.query<ClashRow>(
            'SELECT * FROM becomuna_auth.class_schedule_check($1,$2,$3,$4)',
            [classId, query.occurrenceId ?? null, query.startsAt, query.endsAt],
          );
          return { clashes: rows.map(clashItem) };
        },
      );
    },
    /** Every date of a weekly pattern, before anything is created. */
    patternDates(credential: string, classId: string, query: PatternQuery) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireSchedulableClass(sql, principal, classId);
          const { rows } = await sql.query<PatternDateRow>(
            `SELECT occurs_on::text, starts_at, ends_at, problem, clashes
             FROM becomuna_auth.class_session_pattern_check($1,$2,$3,$4,$5,$6,$7)`,
            [
              classId,
              query.weekdays.split(',').map(Number),
              query.firstDate,
              query.lastDate,
              query.startTime,
              query.endTime,
              query.timezone,
            ],
          );
          return {
            items: rows.map((row) => ({
              date: row.occurs_on,
              startsAt: row.starts_at.toISOString(),
              endsAt: row.ends_at.toISOString(),
              problem: row.problem,
              clashes: row.clashes.map((clash) =>
                clashItem({
                  ...clash,
                  starts_at: clash.starts_at && new Date(clash.starts_at),
                  ends_at: clash.ends_at && new Date(clash.ends_at),
                } as ClashRow),
              ),
            })),
          };
        },
      );
    },
    createPattern(
      credential: string,
      classId: string,
      patternId: string,
      body: PatternBody,
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const { sessionId, digest, organizationId, operationId } =
            requireAdministrativeScope(principal);
          const { rows } = await sql.query<{
            session_count: number;
            repeated: boolean;
          }>(
            `SELECT session_count, repeated
             FROM becomuna_auth.create_class_session_pattern(
               $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
            [
              sessionId,
              digest,
              patternId,
              classId,
              body.calendarId,
              body.title,
              body.weekdays,
              body.firstDate,
              body.lastDate,
              body.startTime,
              body.endTime,
              body.timezone,
              body.skipDates ?? [],
              organizationId,
              operationId,
              body.acceptedClashes ?? [],
            ],
          );
          const created = requireVisibleResult(rows);
          return {
            patternId,
            sessions: created.session_count,
            repeated: created.repeated,
          };
        },
      );
    },
  };
}
