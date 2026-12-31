import type { QueryResult, QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';
import { hasDatabaseFunction } from '../../foundation/installed-function.js';

/**
 * Reads for {@link notificationContexts}. Each goes through a function that
 * already decides what this reader may open.
 */
export type ActorContext = readonly [session: string, digest: string];

const savepoint = 'notification_context';

/** What an access function raises instead of returning nothing. */
const insufficientPrivilege = '42501';

function refused(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === insufficientPrivilege
  );
}

/**
 * Runs a read that may refuse the reader. That leaves the notification unnamed;
 * the feed itself is still theirs to read.
 */
export async function readUnlessRefused<T extends QueryResultRow>(
  sql: Sql,
  read: () => Promise<QueryResult<T>>,
): Promise<T[]> {
  await sql.query(`SAVEPOINT ${savepoint}`);
  try {
    const { rows } = await read();
    await sql.query(`RELEASE SAVEPOINT ${savepoint}`);
    return rows;
  } catch (error) {
    if (!refused(error)) throw error;
    await sql.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
    await sql.query(`RELEASE SAVEPOINT ${savepoint}`);
    return [];
  }
}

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

/** One page of the reader's conversations, in thread order. */
export function conversations(
  sql: Sql,
  context: ActorContext,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    thread_id: string;
    subject: string | null;
    class_title: string | null;
    peer_name: string | null;
  }>(
    `SELECT thread_id, subject, class_title, peer_name
     FROM becomuna_auth.list_my_message_inbox($1, $2, $3, $4, NULL)`,
    [...context, limit, after],
  );
}

/**
 * Exact messages of conversations the reader can open. The history is ordered
 * by id, so the first entry after the id before a message is that message.
 */
export function messages(
  sql: Sql,
  context: ActorContext,
  wanted: { threadId: string; messageId: string; before: string }[],
) {
  return sql.query<{ message_id: string; author_name: string; body: string }>(
    `SELECT message.message_id, message.author_name, message.body
     FROM unnest($3::uuid[], $4::uuid[], $5::uuid[])
       AS wanted(thread_id, message_id, before_id)
     CROSS JOIN LATERAL becomuna_auth.list_message_history(
       $1, $2, wanted.thread_id, 1, wanted.before_id) AS message
     WHERE message.message_id = wanted.message_id AND NOT message.hidden`,
    [
      ...context,
      wanted.map((item) => item.threadId),
      wanted.map((item) => item.messageId),
      wanted.map((item) => item.before),
    ],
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
    body: string;
  }>(
    `SELECT announcement_id, class_title, author_name, title, body
     FROM becomuna_auth.list_my_class_announcements($1, $2, 100, NULL)
     WHERE announcement_id = ANY($3::uuid[])`,
    [...context, announcementIds],
  );
}

export function organizationAnnouncements(
  sql: Sql,
  context: ActorContext,
  announcementIds: string[],
) {
  return sql.query<{ announcement_id: string; title: string; body: string }>(
    `SELECT announcement_id, title, body
     FROM becomuna_auth.list_my_organization_announcements($1, $2, 100, NULL)
     WHERE announcement_id = ANY($3::uuid[])`,
    [...context, announcementIds],
  );
}

export function organizationAlerts(sql: Sql, alertIds: string[]) {
  return sql.query<{ alert_id: string; title: string; body: string }>(
    `SELECT alert.alert_id, alert.title, alert.body
     FROM unnest($1::uuid[]) AS wanted(id)
     CROSS JOIN LATERAL becomuna_auth.organization_alert(wanted.id) AS alert`,
    [alertIds],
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

/** The learner a row is about, unless that is the reader. */
const learnerId = `CASE WHEN learner.name IS NOT NULL THEN learner.id END AS learner_id`;

/** The reader, unnamed, and each learner they support by first name. */
const readerAndLearners = `(
       SELECT becomuna_auth.actor() AS id, NULL::text AS name
       UNION
       SELECT person_id, given_name FROM becomuna_auth.my_dependents(100)
     ) AS learner`;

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
    learner_id: string | null;
  }>(
    `SELECT DISTINCT work.evaluation_id, work.title, learner.name AS learner_name,
            ${learnerId}
     FROM ${readerAndLearners}
     CROSS JOIN unnest($1::uuid[]) AS wanted(id)
     CROSS JOIN LATERAL becomuna_auth.released_gradebook(
       learner.id, wanted.id, 100, NULL) AS work
     WHERE work.evaluation_id = ANY($2::uuid[])`,
    [classIds, evaluationIds],
  );
}

/**
 * Whom and what the reader's own notices about report cards, credentials,
 * support referrals, custody decisions and a child's class sessions concern.
 */
export function notificationLearners(sql: Sql, notificationIds: string[]) {
  return sql.query<{
    notification_id: string;
    learner_name: string | null;
    title: string | null;
    class_title: string | null;
    learner_id: string | null;
    class_id: string | null;
    calendar_row_id: string | null;
  }>(
    `SELECT notification_id, learner_name, title, class_title, learner_id, class_id,
            calendar_row_id
     FROM becomuna_auth.my_notification_learners($1)`,
    [notificationIds],
  );
}

export function learners(sql: Sql, learnerIds: string[]) {
  return sql.query<{ person_id: string; given_name: string }>(
    `SELECT DISTINCT person_id, given_name
     FROM becomuna_auth.my_dependents(100) WHERE person_id = ANY($1::uuid[])`,
    [learnerIds],
  );
}

/** Program enrollments of the reader and the learners they support. */
export function enrollments(sql: Sql, enrollmentIds: string[]) {
  return sql.query<{
    enrollment_id: string;
    learner_name: string | null;
    learner_id: string | null;
    program: string;
  }>(
    `SELECT enrollment_id, CASE WHEN is_self THEN NULL ELSE given_name END AS learner_name,
            CASE WHEN is_self THEN NULL ELSE person_id END AS learner_id,
            deployment_name AS program
     FROM becomuna_auth.my_program_enrollments(100, NULL)
     WHERE enrollment_id = ANY($1::uuid[])`,
    [enrollmentIds],
  );
}

/**
 * Whose recorded absences these are, for a guardian who may read attendance.
 * Records are ordered by id, as in {@link messages}.
 */
export function absences(
  sql: Sql,
  wanted: { attendanceId: string; before: string }[],
) {
  return sql.query<{
    attendance_id: string;
    learner_name: string | null;
    learner_id: string | null;
  }>(
    `SELECT DISTINCT record.attendance_id, learner.name AS learner_name,
            ${learnerId}
     FROM ${readerAndLearners}
     CROSS JOIN unnest($1::uuid[], $2::uuid[]) AS wanted(id, before_id)
     CROSS JOIN LATERAL becomuna_auth.personal_daily_attendance(
       learner.id, NULL, 1, wanted.before_id) AS record
     WHERE record.attendance_id = wanted.id`,
    [
      wanted.map((item) => item.attendanceId),
      wanted.map((item) => item.before),
    ],
  );
}

/** Excuse requests and absence notices the reader sent or are about them. */
export function attendanceRequests(sql: Sql, ids: string[]) {
  return sql.query<{
    id: string;
    learner_name: string | null;
    learner_id: string | null;
    day: string;
  }>(
    `SELECT request.request_id AS id, learner.name AS learner_name,
            ${learnerId},
            request.attendance_date::text AS day
     FROM ${readerAndLearners}
     CROSS JOIN LATERAL becomuna_auth.list_attendance_excuse_requests(
       learner.id, NULL, 100, NULL) AS request
     WHERE request.request_id = ANY($1::uuid[])
     UNION
     SELECT notice.notice_id, learner.name, ${learnerId},
            notice.attendance_date::text
     FROM ${readerAndLearners}
     CROSS JOIN LATERAL becomuna_auth.list_attendance_absence_notices(
       learner.id, NULL, 100, NULL) AS notice
     WHERE notice.notice_id = ANY($1::uuid[])`,
    [ids],
  );
}

export function conferences(sql: Sql, bookingIds: string[]) {
  return sql.query<{
    booking_id: string;
    title: string;
    learner_name: string | null;
    starts_at: Date;
  }>(
    `SELECT booking.booking_id, booking.title, child.given_name AS learner_name,
            booking.starts_at
     FROM becomuna_auth.my_conferences(100, NULL) AS booking
     LEFT JOIN (SELECT DISTINCT person_id, given_name
       FROM becomuna_auth.my_dependents(100)) AS child
       ON child.person_id = booking.learner_id
     WHERE booking.booking_id = ANY($1::uuid[])`,
    [bookingIds],
  );
}

/** Seats held for the reader or a child whose enrollment they handle. */
export async function seatOffers(sql: Sql, reservationIds: string[]) {
  if (!(await hasDatabaseFunction(sql, 'becomuna_auth.my_seat_offers(uuid[])')))
    return [];
  const { rows } = await sql.query<{
    reservation_id: string;
    class_title: string;
    learner_id: string | null;
    learner_name: string | null;
    expires_at: Date;
  }>('SELECT * FROM becomuna_auth.my_seat_offers($1::uuid[])', [
    reservationIds,
  ]);
  return rows;
}

/** Applications of the reader or a learner they support. */
export function familyApplications(sql: Sql, applicationIds: string[]) {
  return sql.query<{
    application_id: string;
    learner_name: string | null;
    program: string;
  }>(
    `SELECT application_id, CASE WHEN is_self THEN NULL ELSE given_name END AS learner_name,
            deployment_name AS program
     FROM becomuna_auth.my_admission_applications(100, NULL)
     WHERE application_id = ANY($1::uuid[])`,
    [applicationIds],
  );
}

/** Applications the reader reviews as a registrar. */
export function reviewedApplications(
  sql: Sql,
  wanted: { operationId: string; itemId: string }[],
) {
  return sql.query<{
    application_id: string;
    learner_name: string;
    program: string;
  }>(
    `SELECT application.application_id, application.deployment_name AS program,
            concat_ws(' ', application.given_name, application.family_name) AS learner_name
     FROM unnest($1::uuid[], $2::uuid[]) AS wanted(operation_id, id)
     CROSS JOIN LATERAL becomuna_auth.registrar_admission_application(
       wanted.operation_id, wanted.id) AS application`,
    [wanted.map((item) => item.operationId), wanted.map((item) => item.itemId)],
  );
}

/** Groups of one class the reader belongs to or is invited to. */
export function studyGroups(sql: Sql, context: ActorContext, classId: string) {
  return sql.query<{ group_id: string; title: string }>(
    `SELECT group_id, title
     FROM becomuna_auth.list_my_study_group_invitations($1, $2, $3, 100, NULL)
     UNION
     SELECT group_id, title
     FROM becomuna_auth.list_class_study_groups($1, $2, $3, 100, NULL)`,
    [...context, classId],
  );
}

/** Groups of one class a learner the reader supports is invited to. */
export function familyStudyGroups(
  sql: Sql,
  context: ActorContext,
  classId: string,
) {
  return sql.query<{ group_id: string; title: string }>(
    `SELECT DISTINCT group_id, group_title AS title
     FROM becomuna_auth.list_study_group_guardian_consents($1, $2, $3, 100, NULL)`,
    [...context, classId],
  );
}

export function healthUpdates(sql: Sql, operationId: string, ids: string[]) {
  return sql.query<{ id: string; learner_name: string }>(
    `SELECT update_id AS id, concat_ws(' ', given_name, family_name) AS learner_name
     FROM becomuna_auth.list_guardian_health_updates($1, false)
     WHERE update_id = ANY($2::uuid[])`,
    [operationId, ids],
  );
}

export function custodyRequests(
  sql: Sql,
  context: ActorContext,
  operationId: string,
  ids: string[],
) {
  return sql.query<{
    id: string;
    learner_name: string;
    requested_by: string | null;
  }>(
    `SELECT (release->>'releaseId')::uuid AS id,
            concat_ws(' ', given_name, family_name) AS learner_name,
            release->>'requestedByName' AS requested_by
     FROM becomuna_auth.list_custody_holds($1, $2, $3, 100, NULL)
     WHERE (release->>'releaseId')::uuid = ANY($4::uuid[])`,
    [...context, operationId, ids],
  );
}

export function safetyAlerts(
  sql: Sql,
  context: ActorContext,
  operationId: string,
  ids: string[],
) {
  return sql.query<{ id: string; learner_name: string | null }>(
    `SELECT report_id AS id, learner_name
     FROM becomuna_auth.list_safety_alerts($1, $2, $3, 100, NULL)
     WHERE report_id = ANY($4::uuid[])`,
    [...context, operationId, ids],
  );
}

export function messageReports(
  sql: Sql,
  context: ActorContext,
  organizationId: string,
  ids: string[],
) {
  return sql.query<{
    id: string;
    reporter_name: string | null;
    author_name: string | null;
    body: string;
  }>(
    `SELECT report_id AS id, reporter_name, author_name, body
     FROM becomuna_auth.list_message_reports($1, $2, $3, 100, NULL)
     WHERE report_id = ANY($4::uuid[])`,
    [...context, organizationId, ids],
  );
}
