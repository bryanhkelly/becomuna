import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';

export interface AssignmentRow extends QueryResultRow {
  id: string;
  assignment_id: string;
  title: string;
  revision_id: string;
  instructions: unknown;
  due_at: Date | null;
}

export interface SubmissionRow extends QueryResultRow {
  submission_id: string;
  revision_id: string;
  recipient_id: string;
  assignment_id: string;
  evaluation_id: string | null;
  learner_person_id: string;
  given_name: string;
  family_name: string;
  state: string;
  revision: number;
  expected_head: number;
  points: string | null;
  feedback: string | null;
  released_at: Date | null;
  response: unknown;
}

export interface GradebookRow extends QueryResultRow {
  id: string;
  item_id: string;
  title: string;
  max_points: string | null;
  revision_id: string;
  points: string | null;
  feedback: string | null;
  released_at: Date;
}

export function learningClasses(sql: Sql, after: string | null = null) {
  return sql.query<{ id: string; cursor_id: string }>(
    `SELECT class_id AS id, class_enrollment_id AS cursor_id
     FROM becomuna_auth.my_classes(100, $1)`,
    [after],
  );
}

export function teachingClasses(sql: Sql, after: string | null = null) {
  return sql.query<{ id: string; cursor_id: string }>(
    `SELECT class_id AS id, class_id AS cursor_id
     FROM becomuna_auth.my_teaching_classes(100, $1)`,
    [after],
  );
}

export function classAccess(sql: Sql, classId: string) {
  return sql.query<{ as_teacher: boolean; as_learner: boolean }>(
    `SELECT as_teacher, as_learner FROM becomuna_auth.class_access($1)`,
    [classId],
  );
}

export function assignments(
  sql: Sql,
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<AssignmentRow>(
    `SELECT recipient_id AS id, assignment_id, title, revision_id, instructions, due_at
     FROM becomuna_auth.my_assignments($1, $2, $3)`,
    [classId, limit, after],
  );
}

export function submissions(
  sql: Sql,
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<SubmissionRow>(
    `SELECT submission_id, revision_id, recipient_id, assignment_id, evaluation_id,
            learner_person_id, given_name, family_name, state, revision, expected_head,
            points::text, feedback, released_at, response
     FROM becomuna_auth.class_submissions($1, $2, $3)`,
    [classId, limit, after],
  );
}

export function gradebook(
  sql: Sql,
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<GradebookRow>(
    `SELECT evaluation_id AS id, item_id, title, max_points::text, revision_id, points::text,
            feedback, released_at
     FROM becomuna_auth.my_gradebook($1, $2, $3)`,
    [classId, limit, after],
  );
}

export function submit(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    recipientId: string;
    submissionId: string;
    revisionId: string;
    response: unknown;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.submit_assignment($1, $2, $3, $4, $5, $6::jsonb) AS id`,
    [
      input.sessionId,
      input.digest,
      input.recipientId,
      input.submissionId,
      input.revisionId,
      JSON.stringify(input.response),
    ],
  );
}

export function grade(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    evaluationId: string;
    submissionRevisionId: string;
    revisionId: string;
    expectedHead: number;
    points: string;
    feedback: string;
    reason: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.grade_submission($1, $2, $3, $4, $5, $6, $7::numeric, $8, $9) AS id`,
    [
      input.sessionId,
      input.digest,
      input.evaluationId,
      input.submissionRevisionId,
      input.revisionId,
      input.expectedHead,
      input.points,
      input.feedback,
      input.reason,
    ],
  );
}

export function release(
  sql: Sql,
  input: { sessionId: string; digest: string; revisionId: string },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.release_grade($1, $2, $3) AS id`,
    [input.sessionId, input.digest, input.revisionId],
  );
}

export function startFixedAssessment(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    administrationId: string;
    enrollmentId: string;
    attemptId: string;
    grantId: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.start_fixed_assessment($1, $2, $3, $4, $5, $6) AS id`,
    [
      input.sessionId,
      input.digest,
      input.administrationId,
      input.enrollmentId,
      input.attemptId,
      input.grantId,
    ],
  );
}

export function saveAssessmentResponse(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    attemptId: string;
    itemId: string;
    responseId: string;
    expectedRevision: number;
    response: Record<string, unknown>;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.save_assessment_response($1, $2, $3, $4, $5, $6, $7::jsonb) AS id`,
    [
      input.sessionId,
      input.digest,
      input.attemptId,
      input.itemId,
      input.responseId,
      input.expectedRevision,
      JSON.stringify(input.response),
    ],
  );
}

export function submitFixedAssessment(
  sql: Sql,
  input: { sessionId: string; digest: string; attemptId: string },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.submit_fixed_assessment($1, $2, $3) AS id`,
    [input.sessionId, input.digest, input.attemptId],
  );
}

export interface AssessmentItemRow extends QueryResultRow {
  item_id: string;
  position: number;
  max_points: string;
  prompt: unknown;
  response_revision: number;
  response: unknown;
}

export function assessmentItems(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    attemptId: string;
    limit: number;
    after: string | null;
  },
) {
  return sql.query<AssessmentItemRow>(
    `SELECT item_id, position, max_points::text, prompt,
            response_revision, response
     FROM becomuna_auth.my_fixed_assessment_items($1, $2, $3, $4, $5)`,
    [
      input.sessionId,
      input.digest,
      input.attemptId,
      input.limit,
      input.after,
    ],
  );
}

export function startStudy(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    enrollmentId: string;
    studyId: string;
    clientId: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.start_learner_study($1, $2, $3, $4, $5) AS id`,
    [
      input.sessionId,
      input.digest,
      input.enrollmentId,
      input.studyId,
      input.clientId,
    ],
  );
}

export function recordStudyActivity(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    studyId: string;
    eventId: string;
    activityId: string;
    eventKey: string;
    kind: string;
    occurredAt: string;
    payload: Record<string, unknown>;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.record_learner_activity(
       $1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9::jsonb
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      input.studyId,
      input.eventId,
      input.activityId,
      input.eventKey,
      input.kind,
      input.occurredAt,
      JSON.stringify(input.payload),
    ],
  );
}

export function endStudy(
  sql: Sql,
  input: { sessionId: string; digest: string; studyId: string },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.end_learner_study($1, $2, $3) AS id`,
    [input.sessionId, input.digest, input.studyId],
  );
}
