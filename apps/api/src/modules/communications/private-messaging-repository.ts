import type { Sql } from '../../foundation/database.js';

type ActorContext = readonly [string, string];
type ScopedContext = readonly [string, string, string];

export interface ContactRow {
  person_id: string;
  display_name: string;
  relationship: string;
  about: string | null;
  organization_id: string;
  organization_name: string;
  guardians_can_read?: boolean;
}

export interface ChildThreadRow {
  thread_id: string;
  subject: string;
  staff_name: string;
  organization_name: string;
  last_message_at: Date | null;
}

export interface ChildMessageRow {
  message_id: string;
  author_name: string;
  body: string;
  sent_at: Date;
}

export interface PrivateThreadRow {
  organization_id: string;
  peer_id: string;
  peer_name: string;
  can_post: boolean;
  blocked: boolean;
  can_block: boolean;
}

export interface MessageReportRow {
  report_id: string;
  reported_at: Date;
  reporter_name: string;
  reason: string;
  author_name: string;
  body: string;
  sent_at: Date;
}

export function contacts(
  sql: Sql,
  context: readonly [string, string, string | null],
  search: string | null,
  personId: string | null,
  limit: number,
  after: string | null,
) {
  return sql.query<ContactRow>(
    'SELECT * FROM becomuna_auth.private_message_contacts($1,$2,$3,$4,$5,$6,$7)',
    [...context, search, personId, limit, after],
  );
}

export function startThread(
  sql: Sql,
  context: ScopedContext,
  input: {
    recipientId: string;
    threadId: string;
    messageId: string;
    actorMemberId: string;
    peerMemberId: string;
    eventId: string;
    subject: string;
    body: string;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.start_private_thread($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS id',
    [
      ...context,
      input.recipientId,
      input.threadId,
      input.messageId,
      input.actorMemberId,
      input.peerMemberId,
      input.eventId,
      input.subject,
      input.body,
    ],
  );
}

export function readThread(sql: Sql, context: ScopedContext) {
  return sql.query<PrivateThreadRow>(
    'SELECT * FROM becomuna_auth.read_private_thread($1,$2,$3)',
    [...context],
  );
}

export function setBlock(sql: Sql, context: ScopedContext, blocked: boolean) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.set_private_message_block($1,$2,$3,$4) AS id',
    [...context, blocked],
  );
}

export function reportMessage(
  sql: Sql,
  context: ActorContext,
  threadId: string,
  messageId: string,
  reportId: string,
  reason: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.report_thread_message($1,$2,$3,$4,$5,$6) AS id',
    [...context, threadId, messageId, reportId, reason],
  );
}

export function childThreads(
  sql: Sql,
  context: ScopedContext,
  limit: number,
  after: string | null,
) {
  return sql.query<ChildThreadRow>(
    'SELECT * FROM becomuna_auth.list_child_private_threads($1,$2,$3,$4,$5)',
    [...context, limit, after],
  );
}

export function childMessages(
  sql: Sql,
  context: ScopedContext,
  threadId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<ChildMessageRow>(
    'SELECT * FROM becomuna_auth.list_child_private_messages($1,$2,$3,$4,$5,$6)',
    [...context, threadId, limit, after],
  );
}

export function reports(
  sql: Sql,
  context: ScopedContext,
  limit: number,
  after: string | null,
) {
  return sql.query<MessageReportRow>(
    'SELECT * FROM becomuna_auth.list_message_reports($1,$2,$3,$4,$5)',
    [...context, limit, after],
  );
}

export function decideReport(
  sql: Sql,
  context: ScopedContext,
  reportId: string,
  remove: boolean,
  reason: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.decide_message_report($1,$2,$3,$4,$5,$6) AS id',
    [...context, reportId, remove, reason],
  );
}
