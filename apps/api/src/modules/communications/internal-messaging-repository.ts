import type { Sql } from '../../foundation/database.js';

type ActorContext = readonly [string, string];
type ThreadContext = readonly [string, string, string];

export interface InboxThreadRow {
  thread_id: string;
  subject: string;
  thread_kind:
    | 'private'
    | 'class_discussion'
    | 'lesson_discussion'
    | 'study_group'
    | 'session_chat';
  class_id: string | null;
  lesson_id: string | null;
  study_group_id: string | null;
  session_run_id: string | null;
  state: 'open' | 'locked' | 'closed';
  last_message_at: Date | null;
  unread_count: number;
  can_post: boolean;
  can_moderate: boolean;
  guardians_can_read?: boolean;
}

export interface InboxMessageRow {
  message_id: string;
  author_name: string;
  is_own: boolean;
  body: string;
  sent_at: Date;
  hidden: boolean;
  unread: boolean;
  reply_to_id: string | null;
}

export function listThreads(
  sql: Sql,
  context: ActorContext,
  limit: number,
  after: string | null,
  runId: string | null,
) {
  return sql.query<InboxThreadRow>(
    'SELECT * FROM becomuna_auth.list_my_internal_threads($1,$2,$3,$4,$5)',
    [...context, limit, after, runId],
  );
}

export function listMessages(
  sql: Sql,
  context: ThreadContext,
  limit: number,
  after: string | null,
) {
  return sql.query<InboxMessageRow>(
    'SELECT * FROM becomuna_auth.list_internal_thread_messages($1,$2,$3,$4,$5)',
    [...context, limit, after],
  );
}

export function postMessage(
  sql: Sql,
  context: ThreadContext,
  messageId: string,
  eventId: string,
  body: string,
  replyToId: string | null,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.post_internal_thread_message($1,$2,$3,$4,$5,$6,$7) AS id',
    [...context, messageId, eventId, body, replyToId],
  );
}

export function markRead(sql: Sql, context: ThreadContext, messageId: string) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.mark_internal_message_read($1,$2,$3,$4) AS id',
    [...context, messageId],
  );
}

export function hideMessage(
  sql: Sql,
  context: ThreadContext,
  messageId: string,
  eventId: string,
  reason: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.hide_internal_thread_message($1,$2,$3,$4,$5,$6) AS id',
    [...context, messageId, eventId, reason],
  );
}
