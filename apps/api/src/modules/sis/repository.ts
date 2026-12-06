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
  attendance_date: string;
  state: string;
  recorded_by: string;
  is_current: boolean;
  supersedes_id: string | null;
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

export function attendance(
  sql: Sql,
  operationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<AttendanceRow>(
    `SELECT attendance_id AS id, enrollment_id, learner_id, attendance_date::text,
            state, recorded_by, is_current, supersedes_id
     FROM becomuna_auth.my_daily_attendance($1,$2,$3)`,
    [operationId, limit, after],
  );
}

export function transcripts(
  sql: Sql,
  operationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<TranscriptRow>(
    `SELECT issuance_id AS id, student_record_id, learner_id, snapshot,
            issued_at, supersedes_id
     FROM becomuna_auth.my_academic_transcripts($1,$2,$3)`,
    [operationId, limit, after],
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
            is_current, supersedes_id
     FROM becomuna_auth.personal_daily_attendance($1,$2,$3,$4)`,
    [subjectId, operationId, limit, after],
  );
}

export interface AttendanceExcuseRow extends QueryResultRow {
  request_id: string;
  attendance_id: string;
  enrollment_id: string;
  learner_id: string;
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
    `SELECT request_id, attendance_id, enrollment_id, learner_id,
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
  return sql.query<{ attendance_id: string; state: string; is_current: boolean }>(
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

export function noticeDays(sql: Sql, learnerId: string, from: string, to: string) {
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

export function absenceNotices(sql: Sql, learnerId: string | null, operationId: string | null, limit: number, after: string | null) {
  return sql.query<AbsenceNoticeRow>(
    `SELECT notice_id, enrollment_id, learner_id, operation_id, program_name,
       attendance_date::text, reported_by, reason, state, resolved_by, resolved_at, created_at
     FROM becomuna_auth.list_attendance_absence_notices($1,$2,$3,$4)`,
    [learnerId, operationId, limit, after],
  );
}

export function submitAbsenceNotice(sql: Sql, input: {
  sessionId: string;
  digest: string;
  noticeId: string;
  enrollmentId: string;
  date: string;
  reason: string;
}) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.submit_attendance_absence_notice($1,$2,$3,$4,$5,$6) AS id',
    [input.sessionId, input.digest, input.noticeId, input.enrollmentId, input.date, input.reason],
  );
}

export function resolveAbsenceNotice(sql: Sql, input: {
  sessionId: string;
  digest: string;
  noticeId: string;
  resolutionId: string;
  state: 'acknowledged' | 'withdrawn';
  operationId: string | null;
}) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.resolve_attendance_absence_notice($1,$2,$3,$4,$5,$6) AS id',
    [input.sessionId, input.digest, input.noticeId, input.resolutionId, input.state, input.operationId],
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

export function attendancePeriodSummary(sql: Sql, operationId: string, from: string, to: string) {
  return sql.query<AttendanceSummaryRow>(
    `SELECT attendance_date::text, expected::text, marked::text, unmarked::text,
       present::text, late::text, partial::text, absent::text, excused::text
     FROM becomuna_auth.attendance_period_summary($1,$2,$3)`,
    [operationId, from, to],
  );
}
