import type { QueryResultRow } from 'pg';
import {
  requireAttributedWorkspace,
  withSessionPrincipal,
  type Principal,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';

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
  kind: 'staff' | 'closure' | 'room';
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
  };
}
