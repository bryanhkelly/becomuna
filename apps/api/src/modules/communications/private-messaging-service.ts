import type { Database } from '../../foundation/database.js';
import {
  withAttributedPrincipal as withActor,
  type Principal,
} from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import { instant, pageInput, pageOf } from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';
import * as repository from './private-messaging-repository.js';
import { receipt } from './message-receipt.js';
import {
  messageRecord,
  recordsOfThreads,
  type MessageRecordRef,
} from './message-records.js';

export type Page = { limit?: number; cursor?: string };
export type ContactQuery = Page & { search?: string; personId?: string };
export type StartThread = {
  recipientId: string;
  subject: string;
  body: string;
  idempotencyKey: string;
  about?: MessageRecordRef;
};
export type ReportMessage = { reason: string };
export type DecideReport = { remove: boolean; reason: string };

function scoped(principal: Principal, id: string) {
  return [principal.sessionId, principal.digest, id] as const;
}

function contact(row: repository.ContactRow) {
  return {
    personId: row.person_id,
    displayName: row.display_name,
    relationship: row.relationship,
    about: row.about,
    organizationId: row.organization_id,
    organizationName: row.organization_name,
    guardiansCanRead: row.guardians_can_read ?? false,
  };
}

/** Private conversations between two people of one organization, and the
 * messages people reported. The database decides who may write to whom. */
export function createPrivateMessagingService(database: Database) {
  return {
    contacts(credential: string, query: ContactQuery) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const result = await repository.contacts(
          sql,
          [
            principal.sessionId,
            principal.digest,
            principal.workspace.organizationId,
          ],
          query.search ?? null,
          query.personId ?? null,
          fetchLimit,
          after,
        );
        return pageOf(result.rows.map(contact), limit, (row) => row.personId);
      });
    },
    start(credential: string, organizationId: string, body: StartThread) {
      return withActor(database, credential, false, async (sql, principal) => {
        const id = (purpose: string) =>
          deterministicId([
            purpose,
            principal.actorPersonId,
            organizationId,
            body.idempotencyKey,
          ]);
        const threadId = id('private-thread');
        const messageId = id('private-thread-message');
        const result = await repository.startThread(
          sql,
          scoped(principal, organizationId),
          {
            recipientId: body.recipientId,
            threadId,
            messageId,
            actorMemberId: id('private-thread-actor'),
            peerMemberId: id('private-thread-peer'),
            eventId: id('private-thread-created'),
            subject: body.subject,
            body: body.body,
            about: body.about ?? null,
          },
        );
        receipt(result.rows, threadId);
        return { threadId, messageId };
      });
    },
    /** A record to write about, and whom this person may write to about it. */
    record(credential: string, ref: MessageRecordRef) {
      return withActor(database, credential, true, async (sql, principal) => {
        const actor = [principal.sessionId, principal.digest] as const;
        const row = (await repository.readRecord(sql, actor, ref)).rows[0];
        if (!row)
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        const people = await repository.recordPeople(sql, actor, ref);
        return {
          about: messageRecord(ref, row),
          people: people.rows.map(contact),
        };
      });
    },
    /** The conversations about a record this person takes part in. */
    recordConversations(credential: string, ref: MessageRecordRef) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { rows } = await repository.recordConversations(
          sql,
          [principal.sessionId, principal.digest],
          ref,
        );
        return {
          items: rows.slice(0, 100).map((row) => ({
            threadId: row.thread_id,
            subject: row.subject,
            peerName: row.peer_name,
            startedAt: instant(row.started_at),
            messageCount: row.message_count,
            lastMessage:
              row.last_body === null
                ? null
                : {
                    authorName: row.last_author_name ?? '',
                    own: row.last_is_own === true,
                    body: row.last_body,
                    sentAt: instant(row.last_message_at),
                  },
          })),
          truncated: rows.length > 100,
        };
      });
    },
    thread(credential: string, threadId: string) {
      return withActor(database, credential, true, async (sql, principal) => {
        const row = (
          await repository.readThread(sql, scoped(principal, threadId))
        ).rows[0];
        if (!row)
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        const about = await recordsOfThreads(
          sql,
          [principal.sessionId, principal.digest],
          [threadId],
        );
        return {
          about: about.get(threadId) ?? null,
          organizationId: row.organization_id,
          peerId: row.peer_id,
          peerName: row.peer_name,
          canPost: row.can_post,
          blocked: row.blocked,
          canBlock: row.can_block,
        };
      });
    },
    block(credential: string, threadId: string, blocked: boolean) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await repository.setBlock(
          sql,
          scoped(principal, threadId),
          blocked,
        );
        receipt(result.rows, threadId);
        return { threadId, blocked };
      });
    },
    report(
      credential: string,
      threadId: string,
      messageId: string,
      body: ReportMessage,
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        // One report per person and message, so a repeat returns the first.
        const reportId = deterministicId([
          'message-report',
          principal.actorPersonId,
          messageId,
        ]);
        const result = await repository.reportMessage(
          sql,
          [principal.sessionId, principal.digest],
          threadId,
          messageId,
          reportId,
          body.reason,
        );
        receipt(result.rows, reportId);
        return { reportId };
      });
    },
    /** Conversations between staff and a child, for a guardian to read. */
    childThreads(credential: string, learnerId: string, query: Page) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const result = await repository.childThreads(
          sql,
          scoped(principal, learnerId),
          fetchLimit,
          after,
        );
        const about = await recordsOfThreads(
          sql,
          [principal.sessionId, principal.digest],
          result.rows.map((row) => row.thread_id),
        );
        return pageOf(
          result.rows.map((row) => ({
            threadId: row.thread_id,
            about: about.get(row.thread_id) ?? null,
            subject: row.subject,
            staffName: row.staff_name,
            organizationName: row.organization_name,
            lastMessageAt: row.last_message_at
              ? instant(row.last_message_at)
              : null,
          })),
          limit,
          (row) => row.threadId,
        );
      });
    },
    childMessages(
      credential: string,
      learnerId: string,
      threadId: string,
      query: Page,
    ) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const result = await repository.childMessages(
          sql,
          scoped(principal, learnerId),
          threadId,
          fetchLimit,
          after,
        );
        return pageOf(
          result.rows.map((row) => ({
            messageId: row.message_id,
            authorName: row.author_name,
            body: row.body,
            sentAt: instant(row.sent_at),
          })),
          limit,
          (row) => row.messageId,
        );
      });
    },
    reports(credential: string, organizationId: string, query: Page) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const result = await repository.reports(
          sql,
          scoped(principal, organizationId),
          fetchLimit,
          after,
        );
        return pageOf(
          result.rows.map((row) => ({
            reportId: row.report_id,
            reportedAt: instant(row.reported_at),
            reporterName: row.reporter_name,
            reason: row.reason,
            authorName: row.author_name,
            body: row.body,
            sentAt: instant(row.sent_at),
          })),
          limit,
          (row) => row.reportId,
        );
      });
    },
    decide(
      credential: string,
      organizationId: string,
      reportId: string,
      body: DecideReport,
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await repository.decideReport(
          sql,
          scoped(principal, organizationId),
          reportId,
          body.remove,
          body.reason,
        );
        receipt(result.rows, reportId);
        return { reportId };
      });
    },
  };
}
