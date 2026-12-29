import type { Principal } from '../../foundation/context.js';
import type { Sql } from '../../foundation/database.js';
import * as repository from './notification-context-repository.js';
import type { NotificationRow } from './repository.js';

/** Names shown beside a notification in the app, never stored, emailed or pushed. */
export interface NotificationContext {
  /** Who wrote, or the learner a family notice is about. */
  personName?: string;
  className?: string;
  /** The conversation, announcement, event, assignment or graded work. */
  title?: string;
}

/** The name a conversation shows for someone it does not name. */
const unnamedParticipant = 'Participant';

function text(row: NotificationRow, key: string): string | undefined {
  const value = row.payload[key];
  return typeof value === 'string' && value ? value : undefined;
}

function idsOf(rows: NotificationRow[], key: string): string[] {
  return [
    ...new Set(
      rows.flatMap((row) => {
        const id = text(row, key);
        return id ? [id] : [];
      }),
    ),
  ];
}

/**
 * What a page of notifications is about, read now with the reader's own
 * access. A payload holds only ids, so a name follows a rename and disappears
 * with the reader's access. Anything the reader cannot open stays unnamed.
 * Safety, health, support and custody notices are never named.
 */
export async function notificationContexts(
  sql: Sql,
  principal: Principal,
  rows: NotificationRow[],
): Promise<Map<string, NotificationContext>> {
  const found = new Map<string, NotificationContext>();
  // Conversations and announcements belong to the person, not to someone they
  // represent, and the database refuses them in a represented session.
  const self = principal.representedPersonId === principal.actorPersonId;
  const actor = [principal.sessionId, principal.digest] as const;
  const add = (row: NotificationRow, context: NotificationContext) =>
    found.set(row.id, { ...found.get(row.id), ...context });

  const classIds = new Set(idsOf(rows, 'classId'));
  if (classIds.size) {
    const names = new Map(
      (await repository.classNames(sql, [...classIds])).rows.map((row) => [
        row.class_id,
        row.title,
      ]),
    );
    for (const row of rows) {
      const className = names.get(text(row, 'classId') ?? '');
      if (className) add(row, { className });
    }
  }

  const messages = rows.filter(
    (row) =>
      row.kind === 'message' &&
      ['private_message', 'private_class_message'].includes(
        text(row, 'source') ?? '',
      ),
  );
  if (self && messages.length) {
    const threads = new Map(
      (
        await repository.conversations(sql, actor, idsOf(messages, 'threadId'))
      ).rows.map((row) => [row.thread_id, row]),
    );
    for (const row of messages) {
      const thread = threads.get(text(row, 'threadId') ?? '');
      if (!thread) continue;
      add(row, {
        ...(thread.peer_name && thread.peer_name !== unnamedParticipant
          ? { personName: thread.peer_name }
          : {}),
        ...(thread.class_title ? { className: thread.class_title } : {}),
        ...(thread.subject ? { title: thread.subject } : {}),
      });
    }
  }

  const announcements = rows.filter(
    (row) =>
      row.kind === 'announcement' &&
      text(row, 'source') === 'class_announcement',
  );
  if (self && announcements.length) {
    const read = new Map(
      (
        await repository.announcements(
          sql,
          actor,
          idsOf(announcements, 'announcementId'),
        )
      ).rows.map((row) => [row.announcement_id, row]),
    );
    for (const row of announcements) {
      const announcement = read.get(text(row, 'announcementId') ?? '');
      if (!announcement) continue;
      add(row, {
        ...(announcement.author_name
          ? { personName: announcement.author_name }
          : {}),
        className: announcement.class_title,
        title: announcement.title,
      });
    }
  }

  const events = rows.filter((row) =>
    ['appointment', 'organization_event'].includes(text(row, 'context') ?? ''),
  );
  if (events.length) {
    const titles = new Map(
      (await repository.eventTitles(sql, idsOf(events, 'eventId'))).rows.map(
        (row) => [row.event_id, row.title],
      ),
    );
    for (const row of events) {
      const title = titles.get(text(row, 'eventId') ?? '');
      if (title) add(row, { title });
    }
  }

  const assignments = rows.filter((row) =>
    ['assignment_due', 'work_reopened'].includes(text(row, 'source') ?? ''),
  );
  if (assignments.length) {
    const titles = new Map(
      (
        await repository.assignmentTitles(
          sql,
          idsOf(assignments, 'classId'),
          idsOf(assignments, 'assignmentId'),
        )
      ).rows.map((row) => [row.assignment_id, row.title]),
    );
    for (const row of assignments) {
      const title = titles.get(text(row, 'assignmentId') ?? '');
      if (title) add(row, { title });
    }
  }

  const grades = rows.filter(
    (row) => row.kind === 'academic' && text(row, 'source') === 'grade',
  );
  if (grades.length) {
    const work = new Map(
      (
        await repository.gradedWork(
          sql,
          idsOf(grades, 'classId'),
          idsOf(grades, 'evaluationId'),
        )
      ).rows.map((row) => [row.evaluation_id, row]),
    );
    for (const row of grades) {
      const graded = work.get(text(row, 'evaluationId') ?? '');
      if (!graded) continue;
      add(row, {
        title: graded.title,
        ...(graded.learner_name ? { personName: graded.learner_name } : {}),
      });
    }
  }
  return found;
}
