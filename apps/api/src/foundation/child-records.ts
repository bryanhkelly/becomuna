import type { QueryResultRow } from 'pg';
import type { SessionPrincipal } from './context.js';
import type { Sql } from './database.js';
import { ApiError } from './errors.js';

interface ChildRecordProgramRow extends QueryResultRow {
  operation_id: string;
  operation_name: string;
  issuer_id: string;
  issuer_name: string;
  academic_records: boolean;
  credentials: boolean;
}

export type ChildRecordPurpose = 'academic_records' | 'credentials';

/** The programs whose records of this child the signed-in guardian may read. */
export async function childRecordPrograms(sql: Sql, learnerId: string) {
  const { rows } = await sql.query<ChildRecordProgramRow>(
    `SELECT operation_id, operation_name, issuer_id, issuer_name,
       academic_records, credentials
     FROM becomuna_auth.child_record_programs($1)`,
    [learnerId],
  );
  return rows;
}

/**
 * The child whose record a guardian reads, once the database confirms the
 * school verified them for this purpose there. Undefined when the read is about
 * the person represented. A guardian invited to a whole organization has no
 * program selected, so this takes the place of the workspace check.
 */
export async function verifiedChild(
  sql: Sql,
  principal: SessionPrincipal,
  learnerId: string | undefined,
  operationId: string | undefined,
  purpose: ChildRecordPurpose,
  issuerId?: string,
): Promise<string | undefined> {
  const { actorPersonId, representedPersonId } = principal;
  if (!learnerId || learnerId === actorPersonId) {
    if (learnerId && representedPersonId !== actorPersonId) throw notFound();
    return undefined;
  }
  const acting = learnerId === representedPersonId;
  if (!acting && representedPersonId !== actorPersonId) throw notFound();
  const programs = await childRecordPrograms(sql, learnerId);
  if (
    programs.some(
      (row) =>
        row.operation_id === operationId &&
        row[purpose] &&
        (!issuerId || row.issuer_id === issuerId),
    )
  )
    return learnerId;
  if (!acting) throw notFound();
  return undefined;
}

function notFound() {
  return new ApiError(404, 'not_found', 'The resource was not found.');
}
