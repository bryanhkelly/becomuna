import type { Sql } from '../../foundation/database.js';
import { hasDatabaseFunction } from '../../foundation/installed-function.js';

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
  guardians_can_read: boolean;
  class_title: string | null;
  peer_id: string | null;
  peer_name: string | null;
  about_name: string | null;
  message_count: number;
  first_author_id: string | null;
  first_author_name: string | null;
  first_body: string | null;
  first_sent_at: Date | null;
  last_author_name: string | null;
  last_is_own: boolean | null;
  last_body: string | null;
  own_body: string | null;
  own_sent_at: Date | null;
  follow_up: boolean;
  marked_unread: boolean;
}

export interface MessageClassRow {
  class_id: string;
  title: string;
  teaches: boolean;
  can_start_discussion: boolean;
  next_session_at: Date | null;
  next_session_place: string | null;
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
  author_id: string;
}

export function listThreads(
  sql: Sql,
  context: ActorContext,
  limit: number,
  after: string | null,
  runId: string | null,
) {
  return sql.query<InboxThreadRow>(
    'SELECT * FROM becomuna_auth.list_my_message_inbox($1,$2,$3,$4,$5)',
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
    'SELECT * FROM becomuna_auth.list_message_history($1,$2,$3,$4,$5)',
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
  fileIds?: readonly string[],
) {
  if (fileIds)
    return sql.query<{ id: string }>(
      'SELECT becomuna_auth.post_message_with_files($1,$2,$3,$4,$5,$6,$7,$8) AS id',
      [...context, messageId, eventId, body, replyToId, fileIds],
    );
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.post_internal_thread_message($1,$2,$3,$4,$5,$6,$7) AS id',
    [...context, messageId, eventId, body, replyToId],
  );
}

/** Whether the database takes files in a conversation (migration 0315). */
export function takesMessageFiles(sql: Sql) {
  return hasDatabaseFunction(
    sql,
    'becomuna_auth.post_message_with_files(uuid,text,uuid,uuid,uuid,text,uuid,uuid[])',
  );
}

export function markRead(sql: Sql, context: ThreadContext, messageId: string) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.mark_internal_message_read($1,$2,$3,$4) AS id',
    [...context, messageId],
  );
}

export function markThreadRead(sql: Sql, context: ThreadContext) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.mark_internal_thread_read($1,$2,$3) AS id',
    [...context],
  );
}

export function setThreadMark(
  sql: Sql,
  context: ThreadContext,
  followUp: boolean | null,
  unread: boolean | null,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.set_internal_thread_mark($1,$2,$3,$4,$5) AS id',
    [...context, followUp, unread],
  );
}

export function listMessageClasses(sql: Sql, context: ActorContext) {
  return sql.query<MessageClassRow>(
    'SELECT * FROM becomuna_auth.list_my_message_classes($1,$2)',
    [...context],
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
