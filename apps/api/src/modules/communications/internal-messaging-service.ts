import type { Database } from '../../foundation/database.js';
import {
  withAttributedPrincipal as withActor,
  type Principal,
} from '../../foundation/context.js';
import { ApiError, requireMutationReceipt } from '../../foundation/errors.js';
import { instant, pageInput, pageOf } from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';
import * as repository from './internal-messaging-repository.js';
import { recordsOfThreads } from './message-records.js';

export type Page = { limit?: number; cursor?: string };
export type InboxPage = Page & { sessionRunId?: string };
export type PostMessage = {
  body: string;
  replyToId?: string;
  fileIds?: string[];
  idempotencyKey: string;
};
export type ThreadMark = { followUp?: boolean; unread?: boolean };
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

function threadReceipt(rows: { id: string }[], threadId: string) {
  requireMutationReceipt(rows[0]?.id, threadId, {
    exact: true,
    failure: new ApiError(503, 'unavailable', 'Receipt unavailable.'),
  });
  return { threadId };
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
        const about = await recordsOfThreads(
          sql,
          context(principal),
          result.rows.map((row) => row.thread_id),
        );
        return pageOf(
          result.rows.map((row) => ({
            threadId: row.thread_id,
            about: about.get(row.thread_id) ?? null,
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
            guardiansCanRead: row.guardians_can_read,
            classTitle: row.class_title,
            peerId: row.peer_id,
            peerName: row.peer_name,
            aboutName: row.about_name,
            messageCount: row.message_count,
            firstMessage:
              row.first_author_id && row.first_sent_at
                ? {
                    authorId: row.first_author_id,
                    authorName: row.first_author_name ?? '',
                    body: row.first_body ?? '',
                    sentAt: instant(row.first_sent_at),
                  }
                : null,
            lastMessage:
              row.last_body === null
                ? null
                : {
                    authorName: row.last_author_name ?? '',
                    isOwn: row.last_is_own ?? false,
                    body: row.last_body,
                  },
            ownMessage: row.own_sent_at
              ? { body: row.own_body ?? '', sentAt: instant(row.own_sent_at) }
              : null,
            followUp: row.follow_up,
            markedUnread: row.marked_unread,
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
            authorId: row.author_id,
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
        if (body.fileIds && !(await repository.takesMessageFiles(sql)))
          throw new ApiError(
            503,
            'unavailable',
            'Files cannot be sent yet. Try again later.',
          );
        const result = await repository.postMessage(
          sql,
          [...context(principal), threadId],
          messageId,
          deterministicId(['internal-message-sent', messageId]),
          body.body,
          body.replyToId ?? null,
          body.fileIds,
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
    readAll(credential: string, threadId: string) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await repository.markThreadRead(sql, [
          ...context(principal),
          threadId,
        ]);
        return threadReceipt(result.rows, threadId);
      });
    },
    mark(credential: string, threadId: string, body: ThreadMark) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await repository.setThreadMark(
          sql,
          [...context(principal), threadId],
          body.followUp ?? null,
          body.unread ?? null,
        );
        return threadReceipt(result.rows, threadId);
      });
    },
    classes(credential: string) {
      return withActor(database, credential, true, async (sql, principal) => {
        const result = await repository.listMessageClasses(
          sql,
          context(principal),
        );
        return {
          items: result.rows.map((row) => ({
            classId: row.class_id,
            title: row.title,
            teaches: row.teaches,
            canStartDiscussion: row.can_start_discussion,
            nextSessionAt: row.next_session_at
              ? instant(row.next_session_at)
              : null,
            nextSessionPlace: row.next_session_place,
          })),
        };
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
