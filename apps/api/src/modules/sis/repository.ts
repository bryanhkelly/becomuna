import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';

export interface StudentRow extends QueryResultRow {
  id: string;
  person_id: string;
  institution_id: string;
  student_number: string;
  status: string;
}

export interface AttendanceRow extends QueryResultRow {
  id: string;
  enrollment_id: string;
  learner_id: string;
  learner_name: string;
  attendance_date: string;
  state: string;
  recorded_by: string;
  is_current: boolean;
  supersedes_id: string | null;
  /** Whether a late or partial day was excused; null when nobody has said. */
  excused: boolean | null;
  code: string | null;
  code_name: string | null;
}

export interface TranscriptRow extends QueryResultRow {
  id: string;
  student_record_id: string;
  learner_id: string;
  snapshot: Record<string, unknown>;
  issued_at: Date;
  supersedes_id: string | null;
}

export interface RestrictedRecordRow extends QueryResultRow {
  record_type: string;
  record_id: string;
  state: string;
  details: Record<string, unknown>;
}

export function createYear(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    yearId: string;
    operationId: string;
    name: string;
    startsOn: string;
    endsOn: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.create_academic_year($1,$2,$3,$4,$5,$6,$7) AS id`,
    [
      input.sessionId,
      input.digest,
      input.yearId,
      input.operationId,
      input.name,
      input.startsOn,
      input.endsOn,
    ],
  );
}

export function createTerm(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    termId: string;
    yearId: string;
    name: string;
    startsOn: string;
    endsOn: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.create_academic_term($1,$2,$3,$4,$5,$6,$7) AS id`,
    [
      input.sessionId,
      input.digest,
      input.termId,
      input.yearId,
      input.name,
      input.startsOn,
      input.endsOn,
    ],
  );
}

export function createStudent(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    studentRecordId: string;
    operationId: string;
    personId: string;
    studentNumber: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.create_academic_student($1,$2,$3,$4,$5,$6) AS id`,
    [
      input.sessionId,
      input.digest,
      input.studentRecordId,
      input.operationId,
      input.personId,
      input.studentNumber,
    ],
  );
}

export function placeStudent(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    placementId: string;
    studentRecordId: string;
    enrollmentId: string;
    yearId: string;
    gradeLevel: string;
    validFrom: string;
    validTo: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.place_academic_student(
       $1,$2,$3,$4,$5,$6,$7,$8,$9
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      input.placementId,
      input.studentRecordId,
      input.enrollmentId,
      input.yearId,
      input.gradeLevel,
      input.validFrom,
      input.validTo,
    ],
  );
}

export function recordAttendance(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    attendanceId: string;
    enrollmentId: string;
    attendanceDate: string;
    state: string;
    priorAttendanceId: string | null;
    presenceIds: string[];
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.record_daily_attendance_decision(
       $1,$2,$3,$4,$5,$6,$7,$8
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      input.attendanceId,
      input.enrollmentId,
      input.attendanceDate,
      input.state,
      input.priorAttendanceId,
      input.presenceIds,
    ],
  );
}

export function adoptGrade(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    gradeId: string;
    studentRecordId: string;
    outcomeId: string;
    termId: string | null;
    priorGradeId: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.adopt_official_grade($1,$2,$3,$4,$5,$6,$7) AS id`,
    [
      input.sessionId,
      input.digest,
      input.gradeId,
      input.studentRecordId,
      input.outcomeId,
      input.termId,
      input.priorGradeId,
    ],
  );
}

export function awardCredit(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    awardId: string;
    gradeId: string;
    credits: string;
    subject: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.award_academic_credit($1,$2,$3,$4,$5,$6) AS id`,
    [
      input.sessionId,
      input.digest,
      input.awardId,
      input.gradeId,
      input.credits,
      input.subject,
    ],
  );
}

export function issueTranscript(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    studentRecordId: string;
    operationId: string;
    issuanceId: string;
    priorIssuanceId: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.issue_transcript($1,$2,$3,$4,$5,$6) AS id`,
    [
      input.sessionId,
      input.digest,
      input.studentRecordId,
      input.operationId,
      input.issuanceId,
      input.priorIssuanceId,
    ],
  );
}

export function decideGraduation(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    decisionId: string;
    studentRecordId: string;
    requirementId: string;
    decision: 'approved' | 'denied' | 'deferred';
    priorDecisionId: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.record_graduation_decision(
       $1,$2,$3,$4,$5,$6,$7
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      input.decisionId,
      input.studentRecordId,
      input.requirementId,
      input.decision,
      input.priorDecisionId,
    ],
  );
}

export function students(
  sql: Sql,
  operationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<StudentRow>(
    `SELECT student_record_id AS id, person_id, institution_id, student_number, status
     FROM becomuna_auth.my_academic_students($1,$2,$3)`,
    [operationId, limit, after],
  );
}

/** The excusal and code are read through JSON so this release also runs before
 * the front desk migration adds them. */
export function attendance(
  sql: Sql,
  operationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<AttendanceRow>(
    `SELECT attendance_id AS id, enrollment_id, learner_id, learner_name,
            attendance_date::text, state, recorded_by, is_current, supersedes_id,
            (to_jsonb(d)->>'excused')::boolean AS excused,
            to_jsonb(d)->>'code' AS code, to_jsonb(d)->>'code_name' AS code_name
     FROM becomuna_auth.my_daily_attendance($1,$2,$3) d`,
    [operationId, limit, after],
  );
}

export function transcripts(
  sql: Sql,
  operationId: string,
  limit: number,
  after: string | null,
  learnerId?: string,
) {
  return sql.query<TranscriptRow>(
    `SELECT issuance_id AS id, student_record_id, learner_id, snapshot,
            issued_at, supersedes_id
     FROM becomuna_auth.my_academic_transcripts($1,$2,$3${learnerId ? ',$4' : ''})`,
    [operationId, limit, after, ...(learnerId ? [learnerId] : [])],
  );
}

export function eligibility(
  sql: Sql,
  studentRecordId: string,
  requirementId: string,
) {
  return sql.query<{
    student_record_id: string;
    requirement_id: string;
    required_count: string;
    fulfilled_count: string;
    eligible: boolean;
  }>(
    `SELECT student_record_id, requirement_id, required_count, fulfilled_count, eligible
     FROM becomuna_auth.graduation_eligibility($1,$2)`,
    [studentRecordId, requirementId],
  );
}

export function recordCustody(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    holdId: string;
    operationId: string;
    personId: string;
    reason: string;
    validFrom: string;
    validTo: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.record_custody_hold(
       $1,$2,$3,$4,$5,$6,$7,$8
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      input.holdId,
      input.operationId,
      input.personId,
      input.reason,
      input.validFrom,
      input.validTo,
    ],
  );
}

export function recordHealthVisit(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    visitId: string;
    operationId: string;
    personId: string;
    occurredAt: string;
    details: Record<string, unknown>;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.record_health_visit($1,$2,$3,$4,$5,$6,$7) AS id`,
    [
      input.sessionId,
      input.digest,
      input.visitId,
      input.operationId,
      input.personId,
      input.occurredAt,
      input.details,
    ],
  );
}

export function createSupportPlan(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    planId: string;
    operationId: string;
    personId: string;
    goals: Record<string, unknown>;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.create_support_plan($1,$2,$3,$4,$5,$6) AS id`,
    [
      input.sessionId,
      input.digest,
      input.planId,
      input.operationId,
      input.personId,
      input.goals,
    ],
  );
}

export function openSafeguardingCase(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    caseId: string;
    accessId: string;
    operationId: string;
    personId: string;
    details: Record<string, unknown>;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.open_safeguarding_case(
       $1,$2,$3,$4,$5,$6,$7
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      input.caseId,
      input.accessId,
      input.operationId,
      input.personId,
      input.details,
    ],
  );
}

export function recordPickup(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    pickupId: string;
    presenceId: string;
    collectorId: string;
  },
) {
  return sql.query<{ pickup_id: string; decision: string }>(
    `SELECT pickup_id, decision
     FROM becomuna_auth.record_pickup_decision($1,$2,$3,$4,$5)`,
    [
      input.sessionId,
      input.digest,
      input.pickupId,
      input.presenceId,
      input.collectorId,
    ],
  );
}

export function restrictedRecords(
  sql: Sql,
  operationId: string,
  personId: string,
) {
  return sql.query<RestrictedRecordRow>(
    `SELECT record_type, record_id, state, details
     FROM becomuna_auth.my_restricted_student_records($1,$2)
     ORDER BY record_type, record_id`,
    [operationId, personId],
  );
}

export interface AttendanceRecordingRow extends QueryResultRow {
  enrollment_id: string;
  learner_id: string;
  given_name: string;
  family_name: string;
  deployment_id: string;
  deployment_name: string;
  attendance_id: string | null;
  attendance_state: string | null;
  presence_ids: string[];
}

export function attendanceRecordingRoster(
  sql: Sql,
  operationId: string,
  date: string,
  limit: number,
  after: string | null,
) {
  return sql.query<AttendanceRecordingRow>(
    `SELECT enrollment_id, learner_id, given_name, family_name,
            deployment_id, deployment_name, attendance_id,
            attendance_state, presence_ids
     FROM becomuna_auth.daily_attendance_recording_roster($1,$2,$3,$4)`,
    [operationId, date, limit, after],
  );
}

export interface PersonalAttendanceRow extends AttendanceRow {
  operation_id: string;
  operation_name: string;
}

export function personalAttendance(
  sql: Sql,
  subjectId: string,
  operationId: string | null,
  limit: number,
  after: string | null,
) {
  return sql.query<PersonalAttendanceRow>(
    `SELECT attendance_id AS id, enrollment_id, learner_id, operation_id,
            operation_name, attendance_date::text, state, recorded_by,
            is_current, supersedes_id,
            (to_jsonb(d)->>'excused')::boolean AS excused,
            to_jsonb(d)->>'code' AS code, to_jsonb(d)->>'code_name' AS code_name
     FROM becomuna_auth.personal_daily_attendance($1,$2,$3,$4) d`,
    [subjectId, operationId, limit, after],
  );
}

export interface AttendanceExcuseRow extends QueryResultRow {
  request_id: string;
  attendance_id: string;
  enrollment_id: string;
  learner_id: string;
  learner_name: string;
  operation_id: string;
  attendance_date: string;
  request_actor_id: string;
  request_reason: string;
  review_id: string | null;
  review_decision: string;
  review_reason: string | null;
  review_actor_id: string | null;
  reviewable: boolean;
  requested_at: Date;
  reviewed_at: Date | null;
}

export function submitAttendanceExcuse(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    requestId: string;
    attendanceId: string;
    reason: string;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.submit_attendance_excuse($1,$2,$3,$4,$5) AS id',
    [
      input.sessionId,
      input.digest,
      input.requestId,
      input.attendanceId,
      input.reason,
    ],
  );
}

export function reviewAttendanceExcuse(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    requestId: string;
    reviewId: string;
    operationId: string;
    decision: 'approved' | 'denied';
    reason: string;
    correctionId: string | null;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.review_attendance_excuse($1,$2,$3,$4,$5,$6,$7,$8) AS id',
    [
      input.sessionId,
      input.digest,
      input.requestId,
      input.reviewId,
      input.operationId,
      input.decision,
      input.reason,
      input.correctionId,
    ],
  );
}

export function attendanceExcuses(
  sql: Sql,
  subjectId: string | null,
  operationId: string | null,
  limit: number,
  after: string | null,
) {
  return sql.query<AttendanceExcuseRow>(
    `SELECT request_id, attendance_id, enrollment_id, learner_id, learner_name,
            operation_id, attendance_date::text, request_actor_id,
            request_reason, review_id, review_decision, review_reason,
            review_actor_id, reviewable, requested_at, reviewed_at
     FROM becomuna_auth.list_attendance_excuse_requests($1,$2,$3,$4)`,
    [subjectId, operationId, limit, after],
  );
}

export interface ExpectedAttendanceRow extends QueryResultRow {
  enrollment_id: string;
  learner_id: string;
  given_name: string;
  family_name: string;
  deployment_id: string;
  deployment_name: string;
  site_ids: string[];
  occurrence_ids: string[];
  attendance_id: string | null;
  attendance_state: string | null;
}

export function expectedAttendance(
  sql: Sql,
  operationId: string,
  date: string,
  limit: number,
  after: string | null,
) {
  return sql.query<ExpectedAttendanceRow>(
    `SELECT enrollment_id, learner_id, given_name, family_name,
            deployment_id, deployment_name, site_ids, occurrence_ids,
            attendance_id, attendance_state
     FROM becomuna_auth.expected_daily_attendance($1,$2,$3,$4)`,
    [operationId, date, limit, after],
  );
}

/** Gives decisions made in this transaction the school's own codes. */
export function markAttendanceCodes(
  sql: Sql,
  sessionId: string,
  digest: string,
  marks: readonly { attendanceId: string; codeId: string }[],
) {
  return sql.query(
    'SELECT becomuna_auth.mark_attendance_codes($1,$2,$3::uuid[],$4::uuid[])',
    [
      sessionId,
      digest,
      marks.map((mark) => mark.attendanceId),
      marks.map((mark) => mark.codeId),
    ],
  );
}

export interface AttendanceBatchEntry {
  enrollmentId: string;
  attendanceId: string;
  state: string;
  priorAttendanceId?: string | null;
  presenceIds: string[];
}

export function recordAttendanceBatch(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    operationId: string;
    date: string;
    batchId: string;
    entries: AttendanceBatchEntry[];
  },
) {
  return sql.query<{ ids: string[] }>(
    'SELECT becomuna_auth.record_daily_attendance_batch($1,$2,$3,$4,$5,$6::jsonb) AS ids',
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.date,
      input.batchId,
      JSON.stringify(input.entries),
    ],
  );
}

export function attendanceReceipt(
  sql: Sql,
  sessionId: string,
  digest: string,
  attendanceId: string,
) {
  return sql.query<{
    attendance_id: string;
    state: string;
    is_current: boolean;
  }>(
    'SELECT attendance_id, state, is_current FROM becomuna_auth.daily_attendance_receipt($1,$2,$3)',
    [sessionId, digest, attendanceId],
  );
}

export interface NoticeDayRow extends QueryResultRow {
  enrollment_id: string;
  operation_id: string;
  operation_name: string;
  program_name: string;
  attendance_date: string;
  occurrence_ids: string[];
}

export function noticeDays(
  sql: Sql,
  learnerId: string,
  from: string,
  to: string,
) {
  return sql.query<NoticeDayRow>(
    `SELECT enrollment_id, operation_id, operation_name, program_name,
       attendance_date::text, occurrence_ids
     FROM becomuna_auth.personal_attendance_notice_days($1,$2,$3)`,
    [learnerId, from, to],
  );
}

export interface AbsenceNoticeRow extends QueryResultRow {
  notice_id: string;
  enrollment_id: string;
  learner_id: string;
  learner_name: string;
  operation_id: string;
  program_name: string;
  attendance_date: string;
  reported_by: string;
  reason: string;
  state: string;
  resolved_by: string | null;
  resolved_at: Date | null;
  created_at: Date;
}

export function absenceNotices(
  sql: Sql,
  learnerId: string | null,
  operationId: string | null,
  limit: number,
  after: string | null,
) {
  return sql.query<AbsenceNoticeRow>(
    `SELECT notice_id, enrollment_id, learner_id, learner_name, operation_id, program_name,
       attendance_date::text, reported_by, reason, state, resolved_by, resolved_at, created_at
     FROM becomuna_auth.list_attendance_absence_notices($1,$2,$3,$4)`,
    [learnerId, operationId, limit, after],
  );
}

export function submitAbsenceNotice(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    noticeId: string;
    enrollmentId: string;
    date: string;
    reason: string;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.submit_attendance_absence_notice($1,$2,$3,$4,$5,$6) AS id',
    [
      input.sessionId,
      input.digest,
      input.noticeId,
      input.enrollmentId,
      input.date,
      input.reason,
    ],
  );
}

export function resolveAbsenceNotice(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    noticeId: string;
    resolutionId: string;
    state: 'acknowledged' | 'withdrawn';
    operationId: string | null;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.resolve_attendance_absence_notice($1,$2,$3,$4,$5,$6) AS id',
    [
      input.sessionId,
      input.digest,
      input.noticeId,
      input.resolutionId,
      input.state,
      input.operationId,
    ],
  );
}

export interface AttendanceSummaryRow extends QueryResultRow {
  attendance_date: string;
  expected: string;
  marked: string;
  unmarked: string;
  present: string;
  late: string;
  partial: string;
  absent: string;
  excused: string;
}

export function attendancePeriodSummary(
  sql: Sql,
  operationId: string,
  from: string,
  to: string,
) {
  return sql.query<AttendanceSummaryRow>(
    `SELECT attendance_date::text, expected::text, marked::text, unmarked::text,
       present::text, late::text, partial::text, absent::text, excused::text
     FROM becomuna_auth.attendance_period_summary($1,$2,$3)`,
    [operationId, from, to],
  );
}

export interface ReportCardGradeRow extends QueryResultRow {
  id: string;
  student_record_id: string;
  learner_id: string;
  class_id: string;
  class_title: string;
  checkpoint_id: string;
  checkpoint_title: string;
  checkpoint_kind: 'interim' | 'final';
  grading_period_id: string | null;
  grading_period_title: string | null;
  term_id: string | null;
  term_name: string | null;
  year_id: string | null;
  year_name: string | null;
  issuer_id: string;
  issuer_name: string;
  result: Record<string, unknown>;
  finalized_at: Date;
  supersedes_id: string | null;
}

export function reportCardGrades(
  sql: Sql,
  operationId: string,
  learnerId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<ReportCardGradeRow>(
    `SELECT grade_id AS id, student_record_id, learner_id, class_id,
            class_title, checkpoint_id, checkpoint_title, checkpoint_kind,
            grading_period_id, grading_period_title, term_id, term_name,
            year_id, year_name, issuer_id, issuer_name, result, finalized_at,
            supersedes_id
     FROM becomuna_auth.my_report_card_grades($1,$2,$3,$4)`,
    [operationId, learnerId, limit, after],
  );
}

export interface ReportCardPreviewRow extends QueryResultRow {
  enrollment_id: string;
  learner_id: string;
  learner_name: string;
  student_record_id: string | null;
  outcome_id: string | null;
  prior_grade_id: string | null;
  result: Record<string, unknown> | null;
  state:
    | 'student_record_missing'
    | 'grade_not_finalized'
    | 'published'
    | 'correction_ready'
    | 'ready';
}

export interface ReportCardPublicationRow {
  enrollmentId: string;
  studentRecordId: string;
  outcomeId: string;
  priorGradeId: string | null;
}

export interface ReportCardPeriodScope {
  sessionId: string;
  digest: string;
  operationId: string;
  classId: string;
  checkpointId: string;
}

export function reportCardPeriodPreview(
  sql: Sql,
  scope: ReportCardPeriodScope,
  limit: number,
  after: string | null,
) {
  return sql.query<ReportCardPreviewRow>(
    'SELECT * FROM becomuna_auth.report_card_period_preview($1,$2,$3,$4,$5,$6,$7)',
    [
      scope.sessionId,
      scope.digest,
      scope.operationId,
      scope.classId,
      scope.checkpointId,
      limit,
      after,
    ],
  );
}

export function publishReportCardPeriod(
  sql: Sql,
  scope: ReportCardPeriodScope,
  rows: (ReportCardPublicationRow & { gradeId: string })[],
) {
  return sql.query<{ grade_id: string; enrollment_id: string }>(
    'SELECT * FROM becomuna_auth.publish_report_card_period($1,$2,$3,$4,$5,$6::jsonb)',
    [
      scope.sessionId,
      scope.digest,
      scope.operationId,
      scope.classId,
      scope.checkpointId,
      JSON.stringify(rows),
    ],
  );
}

export interface ReportCardPeriodRow extends QueryResultRow {
  period_id: string;
  term_id: string;
  term_name: string;
  year_name: string;
  code: string;
  title: string;
  starts_on: string;
  ends_on: string;
  posting_opens_at: Date | null;
  posting_closes_at: Date | null;
}
export interface ReportCardCheckpointRow extends QueryResultRow {
  checkpoint_id: string;
  period_id: string;
  period_title: string;
  title: string;
  kind: 'interim' | 'final';
  window_start: Date | null;
  window_end: Date | null;
  posting_opens_at: Date | null;
  posting_closes_at: Date | null;
}
export interface GradingPeriodInput {
  termId: string;
  code: string;
  title: string;
  startsOn: string;
  endsOn: string;
  postingOpensAt?: string | null;
  postingClosesAt?: string | null;
  idempotencyKey: string;
}
export interface GradeCheckpointInput {
  periodId: string;
  code: string;
  title: string;
  kind: 'interim' | 'final';
  timezone: string;
  idempotencyKey: string;
}
type PeriodConfigScope = Pick<
  ReportCardPeriodScope,
  'sessionId' | 'digest' | 'operationId'
>;
export function listReportCardPeriods(
  sql: Sql,
  scope: PeriodConfigScope,
  limit: number,
  after: string | null,
) {
  return sql.query<ReportCardPeriodRow>(
    'SELECT period_id,term_id,term_name,year_name,code,title,starts_on::text,ends_on::text,posting_opens_at,posting_closes_at FROM becomuna_auth.list_report_card_periods($1,$2,$3,$4,$5)',
    [scope.sessionId, scope.digest, scope.operationId, limit, after],
  );
}
export function createReportCardPeriod(
  sql: Sql,
  scope: PeriodConfigScope,
  periodId: string,
  body: GradingPeriodInput,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.create_report_card_period($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS id',
    [
      scope.sessionId,
      scope.digest,
      scope.operationId,
      periodId,
      body.termId,
      body.code,
      body.title,
      body.startsOn,
      body.endsOn,
      body.postingOpensAt ?? null,
      body.postingClosesAt ?? null,
    ],
  );
}
export function listReportCardCheckpoints(
  sql: Sql,
  scope: PeriodConfigScope,
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<ReportCardCheckpointRow>(
    'SELECT * FROM becomuna_auth.list_report_card_checkpoints($1,$2,$3,$4,$5,$6)',
    [scope.sessionId, scope.digest, scope.operationId, classId, limit, after],
  );
}
export function createReportCardCheckpoint(
  sql: Sql,
  scope: PeriodConfigScope,
  classId: string,
  checkpointId: string,
  body: GradeCheckpointInput,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.create_report_card_checkpoint($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS id',
    [
      scope.sessionId,
      scope.digest,
      scope.operationId,
      classId,
      checkpointId,
      body.periodId,
      body.code,
      body.title,
      body.kind,
      body.timezone,
    ],
  );
}

export interface ClassPeriodPolicyRow extends QueryResultRow {
  binding_id: string;
  policy_version_id: string;
  name: string;
  valid_from: Date;
  valid_to: Date | null;
  method: string | null;
  bands: unknown;
  settings: Record<string, unknown> | null;
}
export interface ClassPeriodPolicyInput {
  operationId: string;
  name: string;
  bands: { label: string; minPercent: number }[];
  validFrom: string;
  validTo: string;
  settings?: Record<string, unknown>;
  idempotencyKey: string;
}
export function classPeriodPolicies(
  sql: Sql,
  scope: PeriodConfigScope,
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<ClassPeriodPolicyRow>(
    'SELECT * FROM becomuna_auth.class_period_policies_with_settings($1,$2,$3,$4,$5,$6)',
    [scope.sessionId, scope.digest, scope.operationId, classId, limit, after],
  );
}
export function configureClassPeriodPolicy(
  sql: Sql,
  scope: PeriodConfigScope,
  classId: string,
  ids: {
    binding: string;
    policy: string;
    policyVersion: string;
    scale: string;
    scaleVersion: string;
  },
  body: ClassPeriodPolicyInput,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.configure_class_period_grading_policy($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14::jsonb) AS id',
    [
      scope.sessionId,
      scope.digest,
      scope.operationId,
      classId,
      ids.binding,
      ids.policy,
      ids.policyVersion,
      ids.scale,
      ids.scaleVersion,
      body.name,
      JSON.stringify(body.bands),
      body.validFrom,
      body.validTo,
      body.settings ? JSON.stringify(body.settings) : null,
    ],
  );
}

export interface SupportSessionScope {
  sessionId: string;
  digest: string;
  operationId: string;
}

export interface SupportReferralRow {
  referral_id: string;
  person_id: string;
  state: string;
  assigned_to: string | null;
  plan_id: string | null;
  reason: string;
}

export interface SupportActionRow {
  action_id: string;
  description: string;
  due_at: Date | null;
  state: string;
}

export function submitSupportReferral(
  sql: Sql,
  input: SupportSessionScope & {
    referralId: string;
    personId: string;
    classId: string | null;
    reason: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.submit_support_referral($1,$2,$3,$4,$5,$6,$7) AS id`,
    [
      input.sessionId,
      input.digest,
      input.referralId,
      input.operationId,
      input.personId,
      input.classId,
      input.reason,
    ],
  );
}

export function mySupportReferrals(
  sql: Sql,
  scope: SupportSessionScope,
  limit: number,
  after: string | null,
) {
  return sql.query<SupportReferralRow>(
    `SELECT referral_id, person_id, state, assigned_to, plan_id, reason
     FROM becomuna_auth.my_support_referrals($1,$2,$3,$4,$5)`,
    [scope.sessionId, scope.digest, scope.operationId, limit, after],
  );
}

export function advanceSupportReferral(
  sql: Sql,
  input: SupportSessionScope & {
    referralId: string;
    eventId: string;
    expectedState: string;
    nextState: string;
    supportPlanId: string | null;
  },
) {
  return sql.query<{ state: string }>(
    `SELECT becomuna_auth.advance_support_referral($1,$2,$3,$4,$5,$6,$7,$8) AS state`,
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.referralId,
      input.eventId,
      input.expectedState,
      input.nextState,
      input.supportPlanId,
    ],
  );
}

export function createSupportAction(
  sql: Sql,
  input: SupportSessionScope & {
    planId: string;
    actionId: string;
    description: string;
    dueAt: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.create_support_action($1,$2,$3,$4,$5,$6,$7) AS id`,
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.planId,
      input.actionId,
      input.description,
      input.dueAt,
    ],
  );
}

export function mySupportActions(
  sql: Sql,
  scope: SupportSessionScope & { planId: string },
  limit: number,
  after: string | null,
) {
  return sql.query<SupportActionRow>(
    `SELECT action_id, description, due_at, state
     FROM becomuna_auth.my_support_actions($1,$2,$3,$4,$5,$6)`,
    [
      scope.sessionId,
      scope.digest,
      scope.operationId,
      scope.planId,
      limit,
      after,
    ],
  );
}

export function advanceSupportAction(
  sql: Sql,
  input: SupportSessionScope & {
    planId: string;
    actionId: string;
    eventId: string;
    expectedState: string;
    nextState: string;
  },
) {
  return sql.query<{ state: string }>(
    `SELECT becomuna_auth.advance_support_action($1,$2,$3,$4,$5,$6,$7,$8) AS state`,
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.planId,
      input.actionId,
      input.eventId,
      input.expectedState,
      input.nextState,
    ],
  );
}

export function advanceSupportPlan(
  sql: Sql,
  input: SupportSessionScope & {
    planId: string;
    eventId: string;
    expectedState: string;
    nextState: string;
  },
) {
  return sql.query<{ state: string }>(
    `SELECT becomuna_auth.advance_support_plan($1,$2,$3,$4,$5,$6,$7) AS state`,
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.planId,
      input.eventId,
      input.expectedState,
      input.nextState,
    ],
  );
}
