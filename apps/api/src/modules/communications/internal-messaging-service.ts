import type { Database } from '../../foundation/database.js';
import {
  withAttributedPrincipal as withActor,
  type Principal,
} from '../../foundation/context.js';
import { ApiError, requireMutationReceipt } from '../../foundation/errors.js';
import { instant, pageInput, pageOf } from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';
import * as repository from './internal-messaging-repository.js';

export type Page = { limit?: number; cursor?: string };
export type InboxPage = Page & { sessionRunId?: string };
export type PostMessage = {
  body: string;
  replyToId?: string;
  idempotencyKey: string;
};
export type HideMessage = { reason: string; idempotencyKey: string };

function context(principal: Principal) {
  return [principal.sessionId, principal.digest] as const;
}

function receipt(rows: { id: string }[], messageId: string) {
  requireMutationReceipt(rows[0]?.id, messageId, {
    exact: true,
    failure: new ApiError(503, 'unavailable', 'Message receipt unavailable.'),
  });
  return { messageId };
}

export function createInternalMessagingService(database: Database) {
  return {
    threads(credential: string, query: InboxPage) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const result = await repository.listThreads(
          sql,
          context(principal),
          fetchLimit,
          after,
          query.sessionRunId ?? null,
        );
        return pageOf(
          result.rows.map((row) => ({
            threadId: row.thread_id,
            subject: row.subject,
            threadKind: row.thread_kind,
            classId: row.class_id,
            lessonId: row.lesson_id,
            studyGroupId: row.study_group_id,
            sessionRunId: row.session_run_id,
            state: row.state,
            lastMessageAt: row.last_message_at
              ? instant(row.last_message_at)
              : null,
            unreadCount: row.unread_count,
            canPost: row.can_post,
            canModerate: row.can_moderate,
            guardiansCanRead: row.guardians_can_read ?? false,
          })),
          limit,
          (row) => row.threadId,
        );
      });
    },
    messages(credential: string, threadId: string, query: Page) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const result = await repository.listMessages(
          sql,
          [...context(principal), threadId],
          fetchLimit,
          after,
        );
        return pageOf(
          result.rows.map((row) => ({
            messageId: row.message_id,
            authorName: row.author_name,
            isOwn: row.is_own,
            body: row.body,
            sentAt: instant(row.sent_at),
            hidden: row.hidden,
            unread: row.unread,
            replyToId: row.reply_to_id,
          })),
          limit,
          (row) => row.messageId,
        );
      });
    },
    post(credential: string, threadId: string, body: PostMessage) {
      return withActor(database, credential, false, async (sql, principal) => {
        const messageId = deterministicId([
          'internal-message',
          principal.actorPersonId,
          threadId,
          body.idempotencyKey,
        ]);
        const result = await repository.postMessage(
          sql,
          [...context(principal), threadId],
          messageId,
          deterministicId(['internal-message-sent', messageId]),
          body.body,
          body.replyToId ?? null,
        );
        return receipt(result.rows, messageId);
      });
    },
    read(credential: string, threadId: string, messageId: string) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await repository.markRead(
          sql,
          [...context(principal), threadId],
          messageId,
        );
        return receipt(result.rows, messageId);
      });
    },
    hide(
      credential: string,
      threadId: string,
      messageId: string,
      body: HideMessage,
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        const eventId = deterministicId([
          'internal-message-moderation',
          principal.actorPersonId,
          threadId,
          body.idempotencyKey,
        ]);
        const result = await repository.hideMessage(
          sql,
          [...context(principal), threadId],
          messageId,
          eventId,
          body.reason,
        );
        return receipt(result.rows, messageId);
      });
    },
  };
}
