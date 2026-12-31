import { hasDatabaseFunction } from '../../foundation/installed-function.js';
import type { AssessmentResultStep } from './contracts.js';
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
  assignment_title?: string;
  submitted_at?: Date | null;
  releasable_grade_revision_id?: string | null;
  attachments?: {
    assetId: string;
    contentType: string;
    fileName?: string | null;
  }[];
}

export interface GradebookRow extends QueryResultRow {
  id: string;
  item_id: string;
  title: string;
  max_points: string | null;
  revision_id: string;
  points: string | null;
  disposition: string;
  feedback: string | null;
  released_at: Date;
  extra_credit: boolean;
}

export interface CurriculumActivityRow extends QueryResultRow {
  activity_id: string;
  lesson_id: string;
  lesson_title: string;
  unit_id: string;
  unit_title: string;
  activity_title: string;
  kind: string;
  configuration: unknown;
  lesson_position: number;
  activity_position: number;
  completed_at: Date | null;
  asset_ids: string[];
}

export interface LearningProgressRow extends QueryResultRow {
  class_enrollment_id: string;
  completed_activity_count: number;
  activity_count: number;
  active_study_seconds: number;
  verified_learning_minutes: string;
}

export interface LessonNoteRow extends QueryResultRow {
  note_id: string;
  lesson_id: string;
  body: string;
  revision: number;
  updated_at: Date;
}

export interface ScoringResponseRow extends QueryResultRow {
  response_id: string;
  attempt_id: string;
  attempt_item_id: string;
  response_revision: number;
  response: unknown;
  item_version_id: string;
  item_position: number;
  max_points: string;
  prompt: unknown;
  scoring_key: unknown;
  score_revision: number;
  points: string | null;
}

interface Command {
  sessionId: string;
  digest: string;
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
    `SELECT * FROM becomuna_auth.staff_submission_review($1, $2, $3)`,
    [classId, limit, after],
  );
}

export function mySubmissions(
  sql: Sql,
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    submission_id: string;
    revision_id: string;
    assignment_id: string;
    state: string;
    revision: number;
    submitted_at: Date | null;
  }>(`SELECT * FROM becomuna_auth.my_class_submissions($1, $2, $3)`, [
    classId,
    limit,
    after,
  ]);
}

export function staffAssignments(
  sql: Sql,
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    assignment_id: string;
    title: string;
    state: string;
    revision_id: string;
    revision: number;
    instructions: string;
    due_at: Date | null;
    item_id: string | null;
    max_points: string | null;
    for_everyone: boolean;
  }>(`SELECT * FROM becomuna_auth.staff_class_assignments($1, $2, $3)`, [
    classId,
    limit,
    after,
  ]);
}

export function staffGradebook(
  sql: Sql,
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    evaluation_id: string;
    item_id: string;
    title: string;
    max_points: string | null;
    learner_person_id: string;
    given_name: string;
    family_name: string;
    revision_id: string;
    revision: number;
    points: string | null;
    feedback: string | null;
    disposition: string;
    state: string;
    released_at: Date | null;
  }>(`SELECT * FROM becomuna_auth.staff_class_gradebook($1, $2, $3)`, [
    classId,
    limit,
    after,
  ]);
}

export function assignmentRecipientById(sql: Sql, assignmentId: string) {
  return sql.query<AssignmentRow>(
    `SELECT recipient_id AS id, assignment_id, title, revision_id, instructions, due_at
     FROM becomuna_auth.my_assignment_recipient_by_id($1)`,
    [assignmentId],
  );
}

export function teacherSubmissionById(
  sql: Sql,
  submissionId: string,
  classId: string | null = null,
) {
  return sql.query<SubmissionRow & { class_id: string }>(
    `SELECT class_id, submission_id, revision_id, recipient_id, assignment_id, evaluation_id,
            learner_person_id, given_name, family_name, state, revision, expected_head,
            points::text, feedback, released_at, response
     FROM becomuna_auth.teacher_submission_by_id($1)
     WHERE ($2::uuid IS NULL OR class_id = $2)`,
    [submissionId, classId],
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
            disposition, feedback, released_at, extra_credit
     FROM becomuna_auth.released_gradebook(becomuna_auth.actor(), $1, $2, $3)`,
    [classId, limit, after],
  );
}

export function guardianGradebook(
  sql: Sql,
  learnerId: string,
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<GradebookRow>(
    `SELECT evaluation_id AS id, item_id, title, max_points::text, revision_id, points::text,
            disposition, feedback, released_at, extra_credit
     FROM becomuna_auth.released_gradebook($1, $2, $3, $4)`,
    [learnerId, classId, limit, after],
  );
}

export function classEnrollments(sql: Sql, classId: string) {
  return sql.query<{ id: string }>(
    `SELECT class_enrollment_id AS id
     FROM becomuna_auth.class_assignment_enrollments($1)`,
    [classId],
  );
}

export function assignmentContext(sql: Sql, assignmentId: string) {
  return sql.query<{
    assignment_id: string;
    class_id: string;
    state: string;
    revision: number;
    revision_id: string;
    published_at: Date | null;
  }>(
    `SELECT assignment_id, class_id, state, revision, revision_id, published_at
     FROM becomuna_auth.assignment_authoring_context($1)`,
    [assignmentId],
  );
}

export function createAssignment(
  sql: Sql,
  input: Command & {
    classId: string;
    assignmentId: string;
    revisionId: string;
    title: string;
    instructions: string;
    dueAt: string | null;
  },
) {
  return sql.query<{ id: string; revision_id: string }>(
    `SELECT assignment_id AS id, revision_id
     FROM becomuna_auth.create_assignment($1, $2, $3, $4, $5, $6, $7, $8::timestamptz)`,
    [
      input.sessionId,
      input.digest,
      input.classId,
      input.assignmentId,
      input.revisionId,
      input.title,
      input.instructions,
      input.dueAt,
    ],
  );
}

export function updateAssignment(
  sql: Sql,
  input: Command & {
    assignmentId: string;
    expectedRevision: number;
    title: string;
    instructions: string;
    dueAt: string | null;
  },
) {
  return sql.query<{ id: string; revision_id: string; revision: number }>(
    `SELECT assignment_id AS id, revision_id, revision
     FROM becomuna_auth.update_assignment($1, $2, $3, $4, $5, $6, $7::timestamptz)`,
    [
      input.sessionId,
      input.digest,
      input.assignmentId,
      input.expectedRevision,
      input.title,
      input.instructions,
      input.dueAt,
    ],
  );
}

export function publishAssignment(
  sql: Sql,
  input: Command & {
    assignmentId: string;
    revisionId: string;
    gradebookItemId: string;
    maxPoints: string;
    recipients: Array<{
      recipientId: string;
      classEnrollmentId: string;
      evaluationId: string;
    }>;
  },
) {
  return sql.query<{ id: string; revision_id: string }>(
    `SELECT assignment_id AS id, revision_id
     FROM becomuna_auth.publish_assignment(
       $1, $2, $3, $4, $5, $6::numeric, $7::jsonb
     )`,
    [
      input.sessionId,
      input.digest,
      input.assignmentId,
      input.revisionId,
      input.gradebookItemId,
      input.maxPoints,
      JSON.stringify(
        input.recipients.map((recipient) => ({
          recipientId: recipient.recipientId,
          classEnrollmentId: recipient.classEnrollmentId,
          evaluationId: recipient.evaluationId,
        })),
      ),
    ],
  );
}

export function curriculum(
  sql: Sql,
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<CurriculumActivityRow>(
    `SELECT activity_id, lesson_id, lesson_title, unit_id, unit_title, activity_title,
            kind, configuration, lesson_position, activity_position, completed_at, asset_ids
     FROM becomuna_auth.my_class_curriculum($1, $2, $3)`,
    [classId, limit, after],
  );
}

export function learningProgress(sql: Sql, classId: string) {
  return sql.query<LearningProgressRow>(
    `SELECT class_enrollment_id, completed_activity_count, activity_count,
            active_study_seconds, verified_learning_minutes::text
     FROM becomuna_auth.my_learning_progress($1)`,
    [classId],
  );
}

export function notes(
  sql: Sql,
  classId: string,
  lessonId: string | null,
  limit: number,
  after: string | null,
) {
  return sql.query<LessonNoteRow>(
    `SELECT note_id, lesson_id, body, revision, updated_at
     FROM becomuna_auth.my_lesson_notes($1, $2, $3, $4)`,
    [classId, lessonId, limit, after],
  );
}

export function saveNote(
  sql: Sql,
  input: Command & {
    enrollmentId: string;
    lessonId: string;
    noteId: string;
    expectedRevision: number;
    body: string;
  },
) {
  return sql.query<{ id: string; revision: number }>(
    `SELECT note_id AS id, revision
     FROM becomuna_auth.save_lesson_note($1, $2, $3, $4, $5, $6, $7)`,
    [
      input.sessionId,
      input.digest,
      input.enrollmentId,
      input.lessonId,
      input.noteId,
      input.expectedRevision,
      input.body,
    ],
  );
}

export function completeActivity(
  sql: Sql,
  input: Command & {
    studyId: string;
    activityId: string;
    completionId: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.complete_learner_activity($1, $2, $3, $4, $5) AS id`,
    [
      input.sessionId,
      input.digest,
      input.studyId,
      input.activityId,
      input.completionId,
    ],
  );
}

export function scoringResponses(
  sql: Sql,
  scoringAssignmentId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<ScoringResponseRow>(
    `SELECT response_id, attempt_id, attempt_item_id, response_revision, response,
            item_version_id, item_position, max_points::text, prompt, scoring_key,
            score_revision, points::text
     FROM becomuna_auth.assessment_scoring_responses($1, $2, $3)`,
    [scoringAssignmentId, limit, after],
  );
}

export async function scoredAttemptResults(
  sql: Sql,
  scoringAssignmentId: string,
  attemptIds: string[],
) {
  // Migration 0316 follows the release that reads it.
  if (
    !attemptIds.length ||
    !(await hasDatabaseFunction(
      sql,
      'becomuna_auth.scored_attempt_results(uuid,uuid[])',
    ))
  )
    return [];
  const { rows } = await sql.query<{
    attempt_id: string;
    revision: number;
    points: string;
    max_points: string;
    step: AssessmentResultStep;
    reason: string | null;
    scores_changed: boolean;
  }>(
    `SELECT attempt_id, revision, points::text, max_points::text, step, reason,
            scores_changed
     FROM becomuna_auth.scored_attempt_results($1, $2)`,
    [scoringAssignmentId, attemptIds],
  );
  return rows;
}

export function scoreAssessmentResponse(
  sql: Sql,
  input: Command & {
    scoringAssignmentId: string;
    responseId: string;
    scoreId: string;
    expectedRevision: number;
    points: string;
  },
) {
  return sql.query<{ id: string; revision: number }>(
    `SELECT score_id AS id, revision
     FROM becomuna_auth.score_assessment_response(
       $1, $2, $3, $4, $5, $6, $7::numeric
     )`,
    [
      input.sessionId,
      input.digest,
      input.scoringAssignmentId,
      input.responseId,
      input.scoreId,
      input.expectedRevision,
      input.points,
    ],
  );
}

export function finalizeAssessment(
  sql: Sql,
  input: Command & {
    attemptId: string;
    resultId: string;
    expectedRevision: number;
  },
) {
  return sql.query<{
    id: string;
    revision: number;
    points: string;
    max_points: string;
  }>(
    `SELECT result_id AS id, revision, points::text, max_points::text
     FROM becomuna_auth.finalize_assessment_result($1, $2, $3, $4, $5)`,
    [
      input.sessionId,
      input.digest,
      input.attemptId,
      input.resultId,
      input.expectedRevision,
    ],
  );
}

export function reviewAssessment(
  sql: Sql,
  input: Command & {
    resultId: string;
    reviewId: string;
    roleAssignmentId: string;
    decision: string;
    reason: string | null;
    evidenceId: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.review_assessment_result(
       $1, $2, $3, $4, $5, $6, $7, $8
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      input.resultId,
      input.reviewId,
      input.roleAssignmentId,
      input.decision,
      input.reason,
      input.evidenceId,
    ],
  );
}

export function assessmentResultContext(sql: Sql, resultId: string) {
  return sql.query<{
    result_id: string;
    attempt_id: string;
    administration_id: string;
    class_enrollment_id: string;
    class_id: string;
  }>(
    `SELECT result_id, attempt_id, administration_id, class_enrollment_id, class_id
     FROM becomuna_auth.assessment_result_authoring_context($1)`,
    [resultId],
  );
}

export function adoptAssessment(
  sql: Sql,
  input: Command & {
    resultId: string;
    reviewId: string;
    gradebookItemId: string;
    evaluationId: string;
    revisionId: string;
    expectedHead: number;
    feedback: string | null;
  },
) {
  return sql.query<{
    evaluation_id: string;
    revision_id: string;
    revision: number;
  }>(
    `SELECT evaluation_id, revision_id, revision
     FROM becomuna_auth.adopt_assessment_result(
       $1, $2, $3, $4, $5, $6, $7, $8, $9
     )`,
    [
      input.sessionId,
      input.digest,
      input.resultId,
      input.reviewId,
      input.gradebookItemId,
      input.evaluationId,
      input.revisionId,
      input.expectedHead,
      input.feedback,
    ],
  );
}

export function authorAssessmentItem(
  sql: Sql,
  input: Command & {
    bankId: string;
    itemId: string;
    versionId: string;
    keyId: string;
    kind: string;
    prompt: Record<string, unknown>;
    maxPoints: string;
    scoringKey: Record<string, unknown>;
  },
) {
  return sql.query<{ item_id: string; version_id: string }>(
    `SELECT item_id, version_id
     FROM becomuna_auth.author_assessment_item(
       $1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::numeric, $10::jsonb
     )`,
    [
      input.sessionId,
      input.digest,
      input.bankId,
      input.itemId,
      input.versionId,
      input.keyId,
      input.kind,
      JSON.stringify(input.prompt),
      input.maxPoints,
      JSON.stringify(input.scoringKey),
    ],
  );
}

export function publishAssessmentItem(
  sql: Sql,
  input: Command & { versionId: string },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.publish_assessment_item($1, $2, $3) AS id`,
    [input.sessionId, input.digest, input.versionId],
  );
}

export function authorAssessmentForm(
  sql: Sql,
  input: Command & {
    ownerId: string;
    assessmentId: string;
    versionId: string;
    title: string;
    configuration: Record<string, unknown>;
    items: Array<{
      versionItemId: string;
      itemVersionId: string;
      position: number;
    }>;
  },
) {
  return sql.query<{ assessment_id: string; version_id: string }>(
    `SELECT assessment_id, version_id
     FROM becomuna_auth.author_assessment_form(
       $1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb
     )`,
    [
      input.sessionId,
      input.digest,
      input.ownerId,
      input.assessmentId,
      input.versionId,
      input.title,
      JSON.stringify(input.configuration),
      JSON.stringify(input.items),
    ],
  );
}

export function publishAssessmentForm(
  sql: Sql,
  input: Command & { versionId: string },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.publish_assessment_form($1, $2, $3) AS id`,
    [input.sessionId, input.digest, input.versionId],
  );
}

export function createAssessmentAdministration(
  sql: Sql,
  input: Command & {
    classId: string;
    versionId: string;
    administrationId: string;
    opensAt: string;
    closesAt: string | null;
    purpose: string;
    requiresGrant: boolean;
    requiresReview: boolean;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.create_assessment_administration(
       $1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $8, $9, $10
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      input.classId,
      input.versionId,
      input.administrationId,
      input.opensAt,
      input.closesAt,
      input.purpose,
      input.requiresGrant,
      input.requiresReview,
    ],
  );
}

export function openAssessmentAdministration(
  sql: Sql,
  input: Command & { administrationId: string },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.open_assessment_administration($1, $2, $3) AS id`,
    [input.sessionId, input.digest, input.administrationId],
  );
}

export function assessmentAdministrationContext(
  sql: Sql,
  administrationId: string,
) {
  return sql.query<{ administration_id: string; class_id: string }>(
    `SELECT administration_id, class_id
     FROM becomuna_auth.assessment_administration_authoring_context($1)`,
    [administrationId],
  );
}

export function appointAssessmentScorer(
  sql: Sql,
  input: Command & {
    administrationId: string;
    appointmentId: string;
    scorerId: string;
    roleAssignmentId: string;
    validFrom: string;
    validTo: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.appoint_assessment_scorer(
       $1, $2, $3, $4, $5, $6, $7::timestamptz, $8::timestamptz
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      input.administrationId,
      input.appointmentId,
      input.scorerId,
      input.roleAssignmentId,
      input.validFrom,
      input.validTo,
    ],
  );
}

export function grantAssessmentAccess(
  sql: Sql,
  input: Command & {
    administrationId: string;
    grantId: string;
    enrollmentId: string;
    validFrom: string;
    validTo: string;
    evidenceId: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.grant_assessment_access(
       $1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $8
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      input.administrationId,
      input.grantId,
      input.enrollmentId,
      input.validFrom,
      input.validTo,
      input.evidenceId,
    ],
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
    uploadIds: string[];
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.submit_assignment_with_files(
       $1, $2, $3, $4, $5, $6::jsonb, $7::uuid[]
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      input.recipientId,
      input.submissionId,
      input.revisionId,
      JSON.stringify(input.response),
      input.uploadIds,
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

export function staffOutstandingWork(
  sql: Sql,
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    evaluation_id: string;
    title: string;
    learner_person_id: string;
    given_name: string;
    family_name: string;
    due_at: Date | null;
    expected_head: number;
    disposition: string | null;
    released_at: Date | null;
  }>(`SELECT * FROM becomuna_auth.staff_outstanding_work($1, $2, $3)`, [
    classId,
    limit,
    after,
  ]);
}

export function recordMissingWork(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    evaluationId: string;
    revisionId: string;
    expectedHead: number;
    reason: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.record_missing_work($1, $2, $3, $4, $5, $6) AS id`,
    [
      input.sessionId,
      input.digest,
      input.evaluationId,
      input.revisionId,
      input.expectedHead,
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
    `SELECT item_id, item_position AS position, max_points::text, prompt,
            response_revision, response
     FROM becomuna_auth.my_fixed_assessment_items($1, $2, $3, $4, $5)`,
    [input.sessionId, input.digest, input.attemptId, input.limit, input.after],
  );
}

export function myOpenAssessments(sql: Sql, classId: string) {
  return sql.query<{
    administration_id: string;
    title: string;
    purpose: string;
    opens_at: Date;
    closes_at: Date | null;
    access_grant_id: string | null;
    class_enrollment_id: string;
    attempt_id: string | null;
  }>(
    `SELECT administration_id, title, purpose, opens_at, closes_at,
            access_grant_id, class_enrollment_id, attempt_id
     FROM becomuna_auth.my_open_assessments($1)`,
    [classId],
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

export interface LearnerGradebookGrantInput {
  classEnrollmentId: string;
  granteeId: string;
  roleAssignmentId: string;
  permission: 'read_gradebook' | 'write_gradebook';
  evidenceVersionId: string;
  validTo: string;
  attestation: string;
  idempotencyKey: string;
}

interface GrantScope {
  sessionId: string;
  digest: string;
  organizationId: string;
  operationId: string;
}

export function grantLearnerGradebookAccess(
  sql: Sql,
  scope: GrantScope,
  grantId: string,
  body: LearnerGradebookGrantInput,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.grant_learner_gradebook_access($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) AS id',
    [
      scope.sessionId,
      scope.digest,
      scope.organizationId,
      scope.operationId,
      grantId,
      body.classEnrollmentId,
      body.granteeId,
      body.roleAssignmentId,
      body.permission,
      body.evidenceVersionId,
      body.validTo,
      body.attestation,
    ],
  );
}

export function revokeLearnerGradebookAccess(
  sql: Sql,
  scope: GrantScope,
  grantId: string,
  reason: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.revoke_learner_gradebook_access($1,$2,$3,$4,$5,$6) AS id',
    [
      scope.sessionId,
      scope.digest,
      scope.organizationId,
      scope.operationId,
      grantId,
      reason,
    ],
  );
}

/** Absent until the credential verification migration is applied. */
interface AwardStatementRow {
  summary?: string | null;
  criteria?: string | null;
  skills?: string[] | null;
  signatory_name?: string | null;
  signatory_title?: string | null;
}

export interface SourceBackedCredentialRow
  extends QueryResultRow, AwardStatementRow {
  id: string;
  credential_version_id: string;
  person_id: string;
  issuer_id: string;
  issued_at: Date;
  expires_at: Date | null;
  revoked_at: Date | null;
  supersedes_id: string | null;
  status: 'current' | 'expired' | 'revoked' | 'superseded' | 'source_invalid';
  award_kind: AwardKind | null;
  title: string | null;
  class_id: string | null;
  issuer_name: string | null;
  class_title: string | null;
  recipient_name: string | null;
  deployment_id: string | null;
  award_source:
    'class_completion' | 'program_completion' | 'verified_activity_time' | null;
  verified_minutes: string | null;
  delivered_by?: string | null;
  verification_code?: string | null;
  shows_name?: boolean;
  may_choose_name?: boolean;
}

export interface PublicCredentialRow extends QueryResultRow, AwardStatementRow {
  delivered_by: string | null;
  title: string;
  kind: AwardKind;
  award_source:
    'class_completion' | 'program_completion' | 'verified_activity_time';
  issuer_name: string;
  recipient_name: string | null;
  issued_at: Date;
  expires_at: Date | null;
  status: SourceBackedCredentialRow['status'];
}

export function publicCredential(sql: Sql, code: string) {
  return sql.query<PublicCredentialRow>(
    'SELECT * FROM becomuna_auth.verify_credential($1)',
    [code],
  );
}

export function setCredentialNameChoice(
  sql: Sql,
  command: Command,
  issuanceId: string,
  showsName: boolean,
) {
  return sql.query<{ shows_name: boolean }>(
    'SELECT becomuna_auth.set_credential_name_choice($1,$2,$3,$4) AS shows_name',
    [command.sessionId, command.digest, issuanceId, showsName],
  );
}

export function sourceBackedCredentials(
  sql: Sql,
  issuerId: string | null,
  limit: number,
  after: string | null,
  recipientId: string | null = null,
  operationId: string | null = null,
) {
  return sql.query<SourceBackedCredentialRow>(
    // That migration adds columns; a ledger behind it simply lacks them.
    `SELECT issuance_id AS id, credential.*
     FROM becomuna_auth.my_source_backed_credentials($1,$2,$3,NULL,$4,$5) credential`,
    [issuerId, limit, after, recipientId, operationId],
  );
}

export type AwardKind = 'completion_certificate' | 'digital_badge';
export type AwardPermission =
  | 'author_learning_credential'
  | 'approve_learning_credential'
  | 'issue_learning_credential'
  | 'revoke_learning_credential';

export function awardCommandScope(
  sql: Sql,
  command: Command,
  classId: string,
  permission: AwardPermission,
) {
  return sql.query<{ organization_id: string; operation_id: string }>(
    'SELECT organization_id, operation_id FROM becomuna_auth.class_award_command_scope($1,$2,$3,$4)',
    [command.sessionId, command.digest, classId, permission],
  );
}

export interface AwardTerms {
  summary: string | null;
  criteria: string | null;
  skills: string[] | null;
  validMonths: number | null;
  expiresOn: string | null;
  signatoryName: string | null;
  signatoryTitle: string | null;
}

/** Nothing when an award states no terms, so the command that existed before
 * it answers. */
function termValues(terms: AwardTerms): unknown[] {
  const values = [
    terms.summary,
    terms.criteria,
    terms.skills,
    terms.validMonths,
    terms.expiresOn,
    terms.signatoryName,
    terms.signatoryTitle,
  ];
  return values.some((value) => value !== null) ? values : [];
}

const placeholders = (values: readonly unknown[]) =>
  values.map((_value, index) => `$${index + 1}`).join(',');

export interface AwardDraftInput extends Partial<AwardTerms> {
  definitionId?: string;
  revision: number;
  title: string;
  kind: AwardKind;
  idempotencyKey: string;
}

export function createAwardDraft(
  sql: Sql,
  command: Command,
  classId: string,
  definitionId: string,
  versionId: string,
  body: AwardDraftInput,
  terms: AwardTerms,
) {
  const values = [
    command.sessionId,
    command.digest,
    classId,
    definitionId,
    versionId,
    body.revision,
    body.title,
    body.kind,
    ...termValues(terms),
  ];
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.create_class_award_draft(${placeholders(values)}) AS id`,
    values,
  );
}

export function transitionAwardVersion(
  sql: Sql,
  command: Command,
  classId: string,
  versionId: string,
  state: 'published' | 'retired',
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.transition_class_award_version($1,$2,$3,$4,$5) AS id',
    [command.sessionId, command.digest, versionId, state, classId],
  );
}

export interface AwardIssueInput {
  versionId: string;
  outcomeId: string;
  priorIssuanceId?: string | null;
  idempotencyKey: string;
}

export function issueAward(
  sql: Sql,
  command: Command,
  classId: string,
  issuanceId: string,
  body: AwardIssueInput,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.issue_class_completion_award($1,$2,$3,$4,$5,$6,$7) AS id',
    [
      command.sessionId,
      command.digest,
      body.versionId,
      body.outcomeId,
      issuanceId,
      body.priorIssuanceId ?? null,
      classId,
    ],
  );
}

export function revokeAward(
  sql: Sql,
  command: Command,
  classId: string,
  issuanceId: string,
  reason: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.revoke_class_completion_award($1,$2,$3,$4,$5) AS id',
    [command.sessionId, command.digest, issuanceId, reason, classId],
  );
}

export interface AwardVersionRow extends QueryResultRow, AwardStatementRow {
  issues_automatically?: boolean;
  valid_months?: number | null;
  expires_on?: string | null;
  version_id: string;
  definition_id: string;
  title: string;
  kind: AwardKind;
  revision: number;
  state: 'draft' | 'published' | 'retired';
  author_id: string;
  approver_id: string | null;
}

export function awardVersions(
  sql: Sql,
  command: Command,
  classId: string,
  permission: AwardPermission,
  limit: number,
  after: string | null,
) {
  return sql.query<AwardVersionRow>(
    'SELECT * FROM becomuna_auth.class_award_versions($1,$2,$3,$4,$5,$6)',
    [command.sessionId, command.digest, classId, permission, limit, after],
  );
}

export interface AwardOutcomeRow extends QueryResultRow {
  outcome_id: string;
  learner_id: string;
  learner_name: string;
  completed_at: Date;
}

export function awardEligibleOutcomes(
  sql: Sql,
  command: Command,
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<AwardOutcomeRow>(
    'SELECT * FROM becomuna_auth.class_award_eligible_outcomes($1,$2,$3,$4,$5)',
    [command.sessionId, command.digest, classId, limit, after],
  );
}

export interface AwardIssuanceRow extends QueryResultRow {
  issuance_id: string;
  version_id: string;
  learner_id: string;
  learner_name: string;
  title: string;
  kind: AwardKind;
  issued_at: Date;
  revoked_at: Date | null;
  supersedes_id: string | null;
  replaced: boolean;
}

export function awardIssuances(
  sql: Sql,
  command: Command,
  classId: string,
  permission: 'issue_learning_credential' | 'revoke_learning_credential',
  limit: number,
  after: string | null,
) {
  return sql.query<AwardIssuanceRow>(
    'SELECT * FROM becomuna_auth.class_award_issuances($1,$2,$3,$4,$5,$6)',
    [command.sessionId, command.digest, classId, permission, limit, after],
  );
}

export interface LearnerCredentialGrantInput {
  classEnrollmentId: string;
  granteeId: string;
  roleAssignmentId: string;
  permission: 'issue_learning_credential' | 'revoke_learning_credential';
  evidenceVersionId: string;
  validTo: string;
  attestation: string;
  idempotencyKey: string;
}

export function grantLearnerCredentialAccess(
  sql: Sql,
  scope: GrantScope,
  grantId: string,
  body: LearnerCredentialGrantInput,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.grant_learner_credential_access($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) AS id',
    [
      scope.sessionId,
      scope.digest,
      scope.organizationId,
      scope.operationId,
      grantId,
      body.classEnrollmentId,
      body.granteeId,
      body.roleAssignmentId,
      body.permission,
      body.evidenceVersionId,
      body.validTo,
      body.attestation,
    ],
  );
}

export function revokeLearnerCredentialAccess(
  sql: Sql,
  scope: GrantScope,
  grantId: string,
  reason: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.revoke_learner_credential_access($1,$2,$3,$4,$5,$6) AS id',
    [
      scope.sessionId,
      scope.digest,
      scope.organizationId,
      scope.operationId,
      grantId,
      reason,
    ],
  );
}

export interface DeploymentAwardDraftInput extends AwardDraftInput {
  followsPathway?: boolean;
  requiredClassIds?: string[];
  minimumVerifiedMinutes?: number | null;
}

export interface DeploymentAwardIssueInput {
  versionId: string;
  enrollmentId: string;
  priorIssuanceId?: string | null;
  idempotencyKey: string;
}

export interface DeploymentAwardVersionRow extends AwardVersionRow {
  required_class_ids: string[];
  minimum_minutes: string | null;
  named_issuer?: string | null;
}

export function deploymentAwardCommandScope(
  sql: Sql,
  command: Command,
  deploymentId: string,
  permission: AwardPermission,
) {
  return sql.query<{ organization_id: string; operation_id: string }>(
    'SELECT organization_id, operation_id FROM becomuna_auth.deployment_award_command_scope($1,$2,$3,$4)',
    [command.sessionId, command.digest, deploymentId, permission],
  );
}

export function deploymentAwardVersions(
  sql: Sql,
  command: Command,
  deploymentId: string,
  permission: AwardPermission,
  limit: number,
  after: string | null,
) {
  return sql.query<DeploymentAwardVersionRow>(
    'SELECT * FROM becomuna_auth.deployment_award_versions($1,$2,$3,$4,$5,$6)',
    [command.sessionId, command.digest, deploymentId, permission, limit, after],
  );
}

export function deploymentPathwayAwardVersions(
  sql: Sql,
  command: Command,
  deploymentId: string,
  permission: AwardPermission,
) {
  return sql.query<{ id: string }>(
    'SELECT id FROM becomuna_auth.deployment_pathway_award_versions($1,$2,$3,$4) AS id',
    [command.sessionId, command.digest, deploymentId, permission],
  );
}

export function deploymentAwardClasses(
  sql: Sql,
  command: Command,
  deploymentId: string,
  permission: AwardPermission,
  limit: number,
  after: string | null,
) {
  return sql.query<{ class_id: string; title: string }>(
    'SELECT * FROM becomuna_auth.deployment_award_classes($1,$2,$3,$4,$5,$6)',
    [command.sessionId, command.digest, deploymentId, permission, limit, after],
  );
}

export function deploymentAwardEligibleEnrollments(
  sql: Sql,
  command: Command,
  deploymentId: string,
  versionId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    enrollment_id: string;
    learner_id: string;
    learner_name: string;
  }>(
    'SELECT * FROM becomuna_auth.deployment_award_eligible_enrollments($1,$2,$3,$4,$5,$6)',
    [command.sessionId, command.digest, deploymentId, versionId, limit, after],
  );
}

export function deploymentAwardIssuances(
  sql: Sql,
  command: Command,
  deploymentId: string,
  permission: 'issue_learning_credential' | 'revoke_learning_credential',
  limit: number,
  after: string | null,
) {
  return sql.query<AwardIssuanceRow>(
    'SELECT * FROM becomuna_auth.deployment_award_issuances($1,$2,$3,$4,$5,$6)',
    [command.sessionId, command.digest, deploymentId, permission, limit, after],
  );
}

export function createDeploymentAwardDraft(
  sql: Sql,
  command: Command,
  deploymentId: string,
  definitionId: string,
  versionId: string,
  body: DeploymentAwardDraftInput,
  terms: AwardTerms,
) {
  const values = [
    command.sessionId,
    command.digest,
    deploymentId,
    definitionId,
    versionId,
    body.revision,
    body.title,
    body.kind,
    ...(body.followsPathway
      ? []
      : [body.requiredClassIds, body.minimumVerifiedMinutes ?? null]),
    ...termValues(terms),
  ];
  if (body.followsPathway)
    return sql.query<{ id: string }>(
      `SELECT becomuna_auth.create_pathway_award_draft(${placeholders(values)}) AS id`,
      values,
    );
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.create_deployment_award_draft(${placeholders(values)}) AS id`,
    values,
  );
}

export function transitionDeploymentAwardVersion(
  sql: Sql,
  command: Command,
  deploymentId: string,
  versionId: string,
  state: 'published' | 'retired',
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.transition_deployment_award_version($1,$2,$3,$4,$5) AS id',
    [command.sessionId, command.digest, deploymentId, versionId, state],
  );
}

export function issueDeploymentAward(
  sql: Sql,
  command: Command,
  deploymentId: string,
  issuanceId: string,
  body: DeploymentAwardIssueInput,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.issue_deployment_award($1,$2,$3,$4,$5,$6,$7) AS id',
    [
      command.sessionId,
      command.digest,
      deploymentId,
      body.versionId,
      body.enrollmentId,
      issuanceId,
      body.priorIssuanceId ?? null,
    ],
  );
}

export function revokeDeploymentAward(
  sql: Sql,
  command: Command,
  deploymentId: string,
  issuanceId: string,
  reason: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.revoke_deployment_award($1,$2,$3,$4,$5) AS id',
    [command.sessionId, command.digest, deploymentId, issuanceId, reason],
  );
}

export interface LearnerCredentialGrantRow extends QueryResultRow {
  grant_id: string;
  learner_id: string;
  learner_name: string;
  grantee_id: string;
  grantee_name: string;
  class_id: string;
  class_title: string;
  permission: 'issue_learning_credential' | 'revoke_learning_credential';
  role_assignment_id: string;
  evidence_version_id: string;
  valid_from: Date;
  valid_to: Date;
  revoked_at: Date | null;
  state: 'active' | 'pending' | 'expired' | 'revoked' | 'inactive';
}

export function listLearnerCredentialGrants(
  sql: Sql,
  scope: GrantScope,
  limit: number,
  after: string | null,
) {
  return sql.query<LearnerCredentialGrantRow>(
    'SELECT * FROM becomuna_auth.list_learner_credential_grants($1,$2,$3,$4,$5,$6)',
    [
      scope.sessionId,
      scope.digest,
      scope.organizationId,
      scope.operationId,
      limit,
      after,
    ],
  );
}

export interface TeacherPeriodCheckpointRow extends QueryResultRow {
  checkpoint_id: string;
  title: string;
  period_title: string;
  window_start: Date;
  window_end: Date;
}
export interface TeacherPeriodGradeRow extends QueryResultRow {
  enrollment_id: string;
  learner_name: string;
  policy_id: string | null;
  result: Record<string, unknown> | null;
  blockers: { itemId?: string | null; title?: string; reason: string }[];
  preview_token: string;
  prior_id: string | null;
  state: 'ready' | 'blocked' | 'finalized' | 'correction_ready';
}
export function teacherPeriodCheckpoints(
  sql: Sql,
  command: Command,
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<TeacherPeriodCheckpointRow>(
    'SELECT * FROM becomuna_auth.teacher_report_card_checkpoints($1,$2,$3,$4,$5)',
    [command.sessionId, command.digest, classId, limit, after],
  );
}
export function teacherPeriodPreview(
  sql: Sql,
  command: Command,
  classId: string,
  checkpointId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<TeacherPeriodGradeRow>(
    'SELECT * FROM becomuna_auth.preview_teacher_period_grades($1,$2,$3,$4,$5,$6)',
    [command.sessionId, command.digest, classId, checkpointId, limit, after],
  );
}
export function finalizeTeacherPeriodGrade(
  sql: Sql,
  command: Command,
  classId: string,
  checkpointId: string,
  enrollmentId: string,
  outcomeId: string,
  previewToken: string,
  reason: string | null,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.finalize_teacher_period_grade($1,$2,$3,$4,$5,$6,$7,$8) AS id',
    [
      command.sessionId,
      command.digest,
      classId,
      checkpointId,
      enrollmentId,
      outcomeId,
      previewToken,
      reason,
    ],
  );
}

export interface ClassRoleCandidateRow extends QueryResultRow {
  assignment_id: string;
  person_id: string;
  given_name: string;
  family_name: string;
  role_code: string;
  scope_kind: string;
  scope_id: string;
  state: string;
  valid_from: Date;
  valid_to: Date | null;
  revoked_at: Date | null;
  class_staff_role: string;
}

/**
 * Role assignments that apply to a Class held by its current staff: the
 * people a teacher may appoint as scorers or name as reviewers.
 */
export function classRoleCandidates(
  sql: Sql,
  input: { sessionId: string; digest: string },
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<ClassRoleCandidateRow>(
    `SELECT assignment_id, person_id, given_name, family_name, role_code,
            scope_kind, scope_id, state, valid_from, valid_to, revoked_at,
            class_staff_role
     FROM becomuna_auth.list_class_role_candidates($1,$2,$3,$4,$5)`,
    [input.sessionId, input.digest, classId, limit, after],
  );
}

export function scoreKeyedResponses(
  sql: Sql,
  input: Command & { scoringAssignmentId: string },
) {
  return sql.query<{ scored: number; remaining: number }>(
    'SELECT scored, remaining FROM becomuna_auth.score_keyed_responses($1, $2, $3)',
    [input.sessionId, input.digest, input.scoringAssignmentId],
  );
}

export function reopenAssignedWork(
  sql: Sql,
  input: Command & {
    classId: string;
    evaluationId: string;
    reopeningId: string;
    submissionId: string | null;
    note: string;
    submitBy: string;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.reopen_assigned_work($1, $2, $3, $4, $5, $6, $7, $8) AS id',
    [
      input.sessionId,
      input.digest,
      input.classId,
      input.evaluationId,
      input.reopeningId,
      input.submissionId,
      input.note,
      input.submitBy,
    ],
  );
}

export function myAssignmentWork(sql: Sql, assignmentId: string) {
  return sql.query<{
    submission_id: string;
    attempt_no: number;
    state: string;
    submitted_at: Date | null;
    response: unknown;
    return_note: string | null;
    returned_at: Date | null;
  }>('SELECT * FROM becomuna_auth.my_assignment_work($1)', [assignmentId]);
}

/** The files each of the caller's own submissions carries. */
export function mySubmittedFiles(sql: Sql, assignmentId: string) {
  return sql.query<{
    submission_id: string;
    operation_id: string;
    asset_id: string;
    content_type: string;
    byte_size: number;
  }>('SELECT * FROM becomuna_auth.my_submitted_files($1)', [assignmentId]);
}

/** The files of these assignments' current revisions, in order. */
export function staffAssignmentFiles(
  sql: Sql,
  classId: string,
  assignmentIds: string[],
) {
  return sql.query<{
    assignment_id: string;
    asset_id: string;
    content_type: string;
    byte_size: number;
    own: boolean;
  }>('SELECT * FROM becomuna_auth.staff_assignment_files($1, $2::uuid[])', [
    classId,
    assignmentIds,
  ]);
}

export function myAssignmentOperation(sql: Sql, assignmentId: string) {
  return sql.query<{ operation_id: string | null }>(
    'SELECT becomuna_auth.my_assignment_operation($1) AS operation_id',
    [assignmentId],
  );
}

export function myAssignmentReopening(sql: Sql, assignmentId: string) {
  return sql.query<{ note: string; submit_by: Date; open: boolean }>(
    'SELECT note, submit_by, open FROM becomuna_auth.my_assignment_reopening($1)',
    [assignmentId],
  );
}

export function missingWorkRule(sql: Sql, classId: string) {
  return sql.query<{
    active: boolean;
    after_hours: number;
    since: Date | null;
    set_by_name: string | null;
  }>('SELECT * FROM becomuna_auth.missing_work_rule($1)', [classId]);
}

export function setMissingWorkRule(
  sql: Sql,
  input: Command & { classId: string; active: boolean; afterHours: number },
) {
  return sql.query(
    'SELECT becomuna_auth.set_missing_work_rule($1, $2, $3, $4, $5)',
    [
      input.sessionId,
      input.digest,
      input.classId,
      input.active,
      input.afterHours,
    ],
  );
}

export function learnerClassAssignments(
  sql: Sql,
  learnerId: string,
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    assignment_id: string;
    title: string;
    instructions: string;
    due_at: Date | null;
    status: string;
    submitted_at: Date | null;
    submit_by: Date | null;
  }>('SELECT * FROM becomuna_auth.learner_class_assignments($1, $2, $3, $4)', [
    learnerId,
    classId,
    limit,
    after,
  ]);
}
