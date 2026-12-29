import type { Sql } from '../../foundation/database.js';

/**
 * Reads for {@link notificationContexts}. Each goes through a function that
 * already decides what this reader may open, and returns nothing otherwise.
 */
type ActorContext = readonly [session: string, digest: string];

export function classNames(sql: Sql, classIds: string[]) {
  return sql.query<{ class_id: string; title: string }>(
    `SELECT class_id, title FROM becomuna_auth.my_classes(100)
      WHERE class_id = ANY($1::uuid[])
     UNION
     SELECT class_id, title FROM becomuna_auth.my_teaching_classes(100)
      WHERE class_id = ANY($1::uuid[])`,
    [classIds],
  );
}

export function conversations(
  sql: Sql,
  context: ActorContext,
  threadIds: string[],
) {
  return sql.query<{
    thread_id: string;
    subject: string | null;
    class_title: string | null;
    peer_name: string | null;
  }>(
    `SELECT thread_id, subject, class_title, peer_name
     FROM becomuna_auth.list_my_message_inbox($1, $2, 100, NULL, NULL)
     WHERE thread_id = ANY($3::uuid[])`,
    [...context, threadIds],
  );
}

export function announcements(
  sql: Sql,
  context: ActorContext,
  announcementIds: string[],
) {
  return sql.query<{
    announcement_id: string;
    class_title: string;
    author_name: string | null;
    title: string;
  }>(
    `SELECT announcement_id, class_title, author_name, title
     FROM becomuna_auth.list_my_class_announcements($1, $2, 100, NULL)
     WHERE announcement_id = ANY($3::uuid[])`,
    [...context, announcementIds],
  );
}

export function eventTitles(sql: Sql, eventIds: string[]) {
  return sql.query<{ event_id: string; title: string | null }>(
    `SELECT event.event_id, event.title
     FROM unnest($1::uuid[]) AS wanted(id)
     CROSS JOIN LATERAL becomuna_auth.my_calendar_event(wanted.id) AS event`,
    [eventIds],
  );
}

export function assignmentTitles(
  sql: Sql,
  classIds: string[],
  assignmentIds: string[],
) {
  return sql.query<{ assignment_id: string; title: string }>(
    `SELECT DISTINCT work.assignment_id, work.title
     FROM unnest($1::uuid[]) AS wanted(id)
     CROSS JOIN LATERAL becomuna_auth.my_assignments(wanted.id, 100) AS work
     WHERE work.assignment_id = ANY($2::uuid[])`,
    [classIds, assignmentIds],
  );
}

/** The reader's own released work, and that of each learner they support. */
export function gradedWork(
  sql: Sql,
  classIds: string[],
  evaluationIds: string[],
) {
  return sql.query<{
    evaluation_id: string;
    title: string;
    learner_name: string | null;
  }>(
    `SELECT DISTINCT work.evaluation_id, work.title, learner.name AS learner_name
     FROM (
       SELECT becomuna_auth.actor() AS id, NULL::text AS name
       UNION
       SELECT person_id, concat_ws(' ', given_name, family_name)
       FROM becomuna_auth.my_dependents(100)
     ) AS learner
     CROSS JOIN unnest($1::uuid[]) AS wanted(id)
     CROSS JOIN LATERAL becomuna_auth.released_gradebook(
       learner.id, wanted.id, 100, NULL) AS work
     WHERE work.evaluation_id = ANY($2::uuid[])`,
    [classIds, evaluationIds],
  );
}
