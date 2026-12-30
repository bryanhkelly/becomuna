import type { Sql } from '../../foundation/database.js';
import { recordSchemaOf, uuidSchema } from '../../foundation/http.js';

const kinds = ['assignment', 'application', 'invoice', 'conference'] as const;
export type MessageRecordKind = (typeof kinds)[number];
export type MessageRecordRef = { kind: MessageRecordKind; id: string };

/** The record a new conversation is about. */
export const messageRecordRefSchema = recordSchemaOf({
  kind: { type: 'string', enum: kinds },
  id: uuidSchema,
});

const optionalId = { ...uuidSchema, nullable: true } as const;
/** A record as this reader may open it now. `side` and the ids say which page
 * opens it: their own, the staff page, or their child's. */
export const messageRecordSchema = recordSchemaOf({
  kind: { type: 'string', enum: kinds },
  id: uuidSchema,
  title: { type: 'string' },
  side: { type: 'string', enum: ['own', 'staff', 'family'] },
  organizationId: uuidSchema,
  classId: optionalId,
  deploymentId: optionalId,
  /** The learner, applicant or payer the record belongs to. */
  personId: optionalId,
});
/** Null without a record, and also when this reader cannot open it. */
export const aboutSchema = { ...messageRecordSchema, nullable: true } as const;

export interface MessageRecordRow {
  title: string;
  side: 'own' | 'staff' | 'family';
  organization_id: string;
  class_id: string | null;
  deployment_id: string | null;
  person_id: string | null;
}

interface ThreadRecordRow extends MessageRecordRow {
  thread_id: string;
  kind: MessageRecordKind;
  record_id: string;
}

export function messageRecord(ref: MessageRecordRef, row: MessageRecordRow) {
  return {
    kind: ref.kind,
    id: ref.id,
    title: row.title,
    side: row.side,
    organizationId: row.organization_id,
    classId: row.class_id,
    deploymentId: row.deployment_id,
    personId: row.person_id,
  };
}

/** What each of these conversations is about, for the signed-in reader. */
export async function recordsOfThreads(
  sql: Sql,
  context: readonly [string, string],
  threadIds: string[],
) {
  const about = new Map<string, ReturnType<typeof messageRecord>>();
  if (!threadIds.length) return about;
  const result = await sql.query<ThreadRecordRow>(
    'SELECT * FROM becomuna_auth.list_thread_records($1,$2,$3::uuid[])',
    [...context, threadIds],
  );
  for (const row of result.rows)
    about.set(
      row.thread_id,
      messageRecord({ kind: row.kind, id: row.record_id }, row),
    );
  return about;
}
