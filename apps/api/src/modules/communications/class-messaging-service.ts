import type { Database, Sql } from '../../foundation/database.js';
import {
  requireCommandAttribution,
  requireWorkspaceSelection,
  withPrincipal,
  type Principal,
} from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import {
  decodeCursor,
  instant,
  limitOf,
  pageOf,
} from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';
import * as repository from './class-messaging-repository.js';

export type Page = { limit?: number; cursor?: string };
export type Reply = { body: string; idempotencyKey: string };
export type StartPrivate = Reply & {
  recipientId: string;
  subject: string;
  guardianAuthorityId?: string;
};
export type CreateDiscussion = Reply & { subject: string; lessonId?: string };
export type Lock = {
  locked: boolean;
  expectedHead: string;
  idempotencyKey: string;
};
export type Hide = { reason: string; idempotencyKey: string };

function withActor<T>(
  database: Database,
  credential: string,
  readOnly: boolean,
  work: (sql: Sql, principal: Principal) => Promise<T>,
) {
  return withPrincipal(
    database,
    credential,
    readOnly,
    async (sql, principal) => {
      requireCommandAttribution(principal);
      requireWorkspaceSelection(principal);
      return work(sql, principal);
    },
  );
}

function context(principal: Principal, classId: string) {
  return [principal.sessionId, principal.digest, classId] as const;
}

function commandId(
  principal: Principal,
  classId: string,
  purpose: string,
  key: string,
  threadId = '',
) {
  return deterministicId([
    purpose,
    principal.actorPersonId,
    classId,
    threadId,
    key,
  ]);
}

function pageInput(query: Page) {
  return {
    limit: limitOf(query.limit),
    after: query.cursor ? decodeCursor(query.cursor) : null,
  };
}

function receipt(rows: { id: string }[], expected: string) {
  if (rows[0]?.id !== expected) {
    throw new ApiError(503, 'unavailable', 'Message receipt unavailable.');
  }
}

export function createClassMessagingService(database: Database) {
  return {
    contacts(credential: string, classId: string, query: Page) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, after } = pageInput(query);
        const result = await repository.contacts(
          sql,
          context(principal, classId),
          limit + 1,
          after,
        );
        return pageOf(
          result.rows.map((row) => ({
            personId: row.person_id,
            displayName: row.display_name,
            directAllowed: row.direct_allowed,
            guardianContexts: row.guardian_contexts,
          })),
          limit,
          (row) => row.personId,
        );
      });
    },
    privateThreads(credential: string, classId: string, query: Page) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, after } = pageInput(query);
        const result = await repository.privateThreads(
          sql,
          context(principal, classId),
          limit + 1,
          after,
        );
        return pageOf(
          result.rows.map((row) => ({
            threadId: row.thread_id,
            subject: row.subject,
            peerId: row.peer_id,
            lastMessageAt: instant(row.last_message_at),
            unreadCount: row.unread_count,
          })),
          limit,
          (row) => row.threadId,
        );
      });
    },
    privateMessages(
      credential: string,
      classId: string,
      threadId: string,
      query: Page,
    ) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, after } = pageInput(query);
        const result = await repository.privateMessages(
          sql,
          [...context(principal, classId), threadId],
          limit + 1,
          after,
        );
        return pageOf(
          result.rows.map((row) => ({
            messageId: row.message_id,
            senderId: row.sender_id,
            isOwn: row.is_own,
            body: row.body,
            sentAt: instant(row.sent_at),
          })),
          limit,
          (row) => row.messageId,
        );
      });
    },
    startPrivate(credential: string, classId: string, body: StartPrivate) {
      return withActor(database, credential, false, async (sql, principal) => {
        const threadId = commandId(
          principal,
          classId,
          'private-class-thread',
          body.idempotencyKey,
        );
        const result = await repository.startPrivate(
          sql,
          context(principal, classId),
          {
            recipientId: body.recipientId,
            guardianAuthorityId: body.guardianAuthorityId ?? null,
            threadId,
            messageId: deterministicId([
              'private-class-first-message',
              threadId,
            ]),
            authorMemberId: deterministicId(['private-class-author', threadId]),
            peerMemberId: deterministicId(['private-class-peer', threadId]),
            eventId: deterministicId([
              'private-class-thread-created',
              threadId,
            ]),
            subject: body.subject,
            body: body.body,
          },
        );
        receipt(result.rows, threadId);
        return { threadId };
      });
    },
    replyPrivate(
      credential: string,
      classId: string,
      threadId: string,
      body: Reply,
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        const messageId = commandId(
          principal,
          classId,
          'private-class-reply',
          body.idempotencyKey,
          threadId,
        );
        const result = await repository.replyPrivate(
          sql,
          [...context(principal, classId), threadId],
          messageId,
          deterministicId(['private-class-message-sent', messageId]),
          body.body,
        );
        receipt(result.rows, messageId);
        return { messageId };
      });
    },
    markPrivateRead(
      credential: string,
      classId: string,
      threadId: string,
      messageId: string,
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await repository.markPrivateRead(
          sql,
          [...context(principal, classId), threadId],
          messageId,
        );
        receipt(result.rows, messageId);
        return { messageId };
      });
    },
    discussions(credential: string, classId: string, query: Page) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, after } = pageInput(query);
        const result = await repository.discussions(
          sql,
          context(principal, classId),
          limit + 1,
          after,
        );
        return pageOf(
          result.rows.map((row) => ({
            threadId: row.thread_id,
            subject: row.subject,
            lessonId: row.lesson_id,
            locked: row.locked,
            headEventId: row.head_event_id,
            canManage: row.can_manage,
          })),
          limit,
          (row) => row.threadId,
        );
      });
    },
    discussionMessages(
      credential: string,
      classId: string,
      threadId: string,
      query: Page,
    ) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, after } = pageInput(query);
        const result = await repository.discussionMessages(
          sql,
          [...context(principal, classId), threadId],
          limit + 1,
          after,
        );
        return pageOf(
          result.rows.map((row) => ({
            messageId: row.message_id,
            senderName: row.sender_name,
            isOwn: row.is_own,
            body: row.body,
            sentAt: instant(row.sent_at),
            hidden: row.hidden,
          })),
          limit,
          (row) => row.messageId,
        );
      });
    },
    createDiscussion(
      credential: string,
      classId: string,
      body: CreateDiscussion,
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        const threadId = commandId(
          principal,
          classId,
          'class-discussion',
          body.idempotencyKey,
        );
        const result = await repository.createDiscussion(
          sql,
          context(principal, classId),
          {
            lessonId: body.lessonId ?? null,
            threadId,
            promptId: deterministicId(['class-discussion-prompt', threadId]),
            eventId: deterministicId(['class-discussion-created', threadId]),
            subject: body.subject,
            body: body.body,
          },
        );
        receipt(result.rows, threadId);
        return { threadId };
      });
    },
    replyDiscussion(
      credential: string,
      classId: string,
      threadId: string,
      body: Reply,
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        const messageId = commandId(
          principal,
          classId,
          'class-discussion-reply',
          body.idempotencyKey,
          threadId,
        );
        const result = await repository.replyDiscussion(
          sql,
          [...context(principal, classId), threadId],
          messageId,
          deterministicId(['class-discussion-message-sent', messageId]),
          body.body,
        );
        receipt(result.rows, messageId);
        return { messageId };
      });
    },
    lockDiscussion(
      credential: string,
      classId: string,
      threadId: string,
      body: Lock,
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        const eventId = commandId(
          principal,
          classId,
          'class-discussion-lock',
          body.idempotencyKey,
          threadId,
        );
        const result = await repository.lockDiscussion(
          sql,
          [...context(principal, classId), threadId],
          eventId,
          body.expectedHead,
          body.locked,
        );
        receipt(result.rows, threadId);
        return { threadId };
      });
    },
    hideDiscussionMessage(
      credential: string,
      classId: string,
      threadId: string,
      messageId: string,
      body: Hide,
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        const eventId = commandId(
          principal,
          classId,
          'class-discussion-moderation',
          body.idempotencyKey,
          threadId,
        );
        const result = await repository.hideDiscussionMessage(
          sql,
          [...context(principal, classId), threadId],
          messageId,
          eventId,
          body.reason,
        );
        receipt(result.rows, messageId);
        return { messageId };
      });
    },
  };
}
