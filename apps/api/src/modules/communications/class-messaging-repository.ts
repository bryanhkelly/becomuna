import type { Sql } from '../../foundation/database.js';
import type { MessageRecordRef } from './message-records.js';

export type ClassContext = readonly [string, string, string];
type ThreadContext = readonly [string, string, string, string];

export interface ContactRow {
  person_id: string;
  display_name: string;
  direct_allowed: boolean;
  guardian_contexts: { guardianAuthorityId: string; dependentName: string }[];
  guardians_can_read?: boolean;
}

export interface PrivateThreadRow {
  thread_id: string;
  subject: string;
  peer_id: string;
  last_message_at: Date;
  unread_count: number;
}

export interface PrivateMessageRow {
  message_id: string;
  sender_id: string;
  is_own: boolean;
  body: string;
  sent_at: Date;
}

export interface DiscussionRow {
  thread_id: string;
  subject: string;
  lesson_id: string | null;
  locked: boolean;
  head_event_id: string;
  can_manage: boolean;
}

export interface DiscussionMessageRow {
  message_id: string;
  sender_name: string;
  is_own: boolean;
  body: string;
  sent_at: Date;
  hidden: boolean;
}

export function contacts(
  sql: Sql,
  context: ClassContext,
  limit: number,
  after: string | null,
) {
  return sql.query<ContactRow>(
    'SELECT * FROM becomuna_auth.class_message_contacts($1,$2,$3,$4,$5)',
    [...context, limit, after],
  );
}

export function privateThreads(
  sql: Sql,
  context: ClassContext,
  limit: number,
  after: string | null,
) {
  return sql.query<PrivateThreadRow>(
    'SELECT * FROM becomuna_auth.list_private_class_threads($1,$2,$3,$4,$5)',
    [...context, limit, after],
  );
}

export function privateMessages(
  sql: Sql,
  context: ThreadContext,
  limit: number,
  after: string | null,
) {
  return sql.query<PrivateMessageRow>(
    'SELECT * FROM becomuna_auth.list_private_class_messages($1,$2,$3,$4,$5,$6)',
    [...context, limit, after],
  );
}

export function startPrivate(
  sql: Sql,
  context: ClassContext,
  input: {
    recipientId: string;
    guardianAuthorityId: string | null;
    threadId: string;
    messageId: string;
    authorMemberId: string;
    peerMemberId: string;
    eventId: string;
    subject: string;
    body: string;
    about: MessageRecordRef | null;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.start_private_class_thread_about($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) AS id',
    [
      ...context,
      input.recipientId,
      input.threadId,
      input.messageId,
      input.authorMemberId,
      input.peerMemberId,
      input.eventId,
      input.subject,
      input.body,
      input.guardianAuthorityId,
      input.about?.kind ?? null,
      input.about?.id ?? null,
    ],
  );
}

export function replyPrivate(
  sql: Sql,
  context: ThreadContext,
  messageId: string,
  eventId: string,
  body: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.reply_private_class_thread($1,$2,$3,$4,$5,$6,$7) AS id',
    [...context, messageId, eventId, body],
  );
}

export function discussions(
  sql: Sql,
  context: ClassContext,
  limit: number,
  after: string | null,
) {
  return sql.query<DiscussionRow>(
    'SELECT * FROM becomuna_auth.list_class_discussions($1,$2,$3,$4,$5)',
    [...context, limit, after],
  );
}

export function discussionMessages(
  sql: Sql,
  context: ThreadContext,
  limit: number,
  after: string | null,
) {
  return sql.query<DiscussionMessageRow>(
    'SELECT * FROM becomuna_auth.list_class_discussion_messages($1,$2,$3,$4,$5,$6)',
    [...context, limit, after],
  );
}

export function createDiscussion(
  sql: Sql,
  context: ClassContext,
  input: {
    lessonId: string | null;
    threadId: string;
    promptId: string;
    eventId: string;
    subject: string;
    body: string;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.create_class_discussion($1,$2,$3,$4,$5,$6,$7,$8,$9) AS id',
    [
      ...context,
      input.lessonId,
      input.threadId,
      input.promptId,
      input.eventId,
      input.subject,
      input.body,
    ],
  );
}

export function replyDiscussion(
  sql: Sql,
  context: ThreadContext,
  messageId: string,
  eventId: string,
  body: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.post_class_discussion($1,$2,$3,$4,$5,$6,$7) AS id',
    [...context, messageId, eventId, body],
  );
}

export function lockDiscussion(
  sql: Sql,
  context: ThreadContext,
  eventId: string,
  expectedHead: string,
  locked: boolean,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.set_class_discussion_lock($1,$2,$3,$4,$5,$6,$7) AS id',
    [...context, eventId, expectedHead, locked],
  );
}

export function hideDiscussionMessage(
  sql: Sql,
  context: ThreadContext,
  messageId: string,
  eventId: string,
  reason: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.hide_class_discussion_message($1,$2,$3,$4,$5,$6,$7) AS id',
    [...context, messageId, eventId, reason],
  );
}

export function markPrivateRead(
  sql: Sql,
  context: ThreadContext,
  messageId: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.mark_private_class_message_read($1,$2,$3,$4,$5) AS id',
    [...context, messageId],
  );
}
