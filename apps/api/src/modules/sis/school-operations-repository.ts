import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';
import { hasDatabaseFunction } from '../../foundation/installed-function.js';

export interface FieldTripRow extends QueryResultRow {
  trip_id: string;
  title: string;
  destination: string;
  state: string;
  starts_at: Date;
  ends_at: Date;
  permission_text: string | null;
  permission_version: string | null;
  invited: number;
  confirmed: number;
}

export interface FieldTripDetailRow extends QueryResultRow {
  trip_id: string;
  operation_id: string;
  title: string;
  destination: string;
  state: string;
  starts_at: Date;
  ends_at: Date;
  permission_text: string | null;
  permission_version: string | null;
  can_manage: boolean;
}

export interface FieldTripParticipantRow extends QueryResultRow {
  participant_id: string;
  enrollment_id: string;
  learner_id: string;
  given_name: string;
  family_name: string;
  state: string;
  consent_id: string | null;
}

export interface MyFieldTripRow extends QueryResultRow {
  trip_id: string;
  participant_id: string;
  learner_id: string;
  given_name: string;
  family_name: string;
  title: string;
  destination: string;
  trip_state: string;
  participant_state: string;
  starts_at: Date;
  ends_at: Date;
  permission_text: string | null;
  permission_version: string | null;
  can_decide: boolean;
}

export interface EnrichmentSeasonRow extends QueryResultRow {
  program_id: string;
  title: string;
  blueprint_code: string;
  deployment_id: string;
  deployment_name: string;
  class_id: string;
  class_title: string;
  registration_open: boolean;
}

export interface CourseChangeRow extends QueryResultRow {
  request_id: string;
  learner_id: string;
  given_name: string;
  family_name: string;
  kind: string;
  class_id: string;
  class_enrollment_id: string | null;
  class_title: string;
  guardian_state: string;
  state: string;
  created_at: Date;
  can_approve: boolean;
}

export interface CourseChangeDetailRow extends QueryResultRow {
  request_id: string;
  operation_id: string;
  learner_id: string;
  kind: string;
  class_id: string;
  class_enrollment_id: string | null;
  guardian_state: string;
  state: string;
  admission_offer_id: string | null;
}

export interface RecordsTransferRow extends QueryResultRow {
  request_id: string;
  learner_id: string;
  given_name: string;
  family_name: string;
  destination_name: string;
  destination_email: string | null;
  last_day: string | null;
  state: string;
  transcript_id: string | null;
  created_at: Date;
  transcripts: { id: string; issuedAt: string }[];
}

export interface CredentialReleaseRow extends QueryResultRow {
  release_id: string;
  issuance_id: string;
  kind: string;
  learner_name: string;
  recipient_id: string;
  recipient_name: string;
  purpose: string;
  state: string;
  expires_at: Date;
  created_at: Date;
}

export interface MyCredentialReleaseRow extends QueryResultRow {
  release_id: string;
  issuance_id: string;
  kind: string;
  purpose: string;
  state: string;
  expires_at: Date;
  can_open: boolean;
}

export interface CredentialAccessRow extends QueryResultRow {
  access_id: string;
  actor_id: string;
  actor_name: string;
  action: string;
  created_at: Date;
}

export interface HealthUpdateRow extends QueryResultRow {
  update_id: string;
  learner_id: string;
  given_name: string;
  family_name: string;
  details: unknown;
  state: string;
  created_at: Date;
  decision_note: string | null;
}

export interface OpenedCredentialRow extends QueryResultRow {
  access_id: string;
  kind: string;
  issued_at: Date;
  issuer_name: string;
  snapshot: Record<string, unknown>;
}

export interface CourseChangeClassRow extends QueryResultRow {
  class_id: string;
  class_title: string;
  program_title: string;
  placed: boolean;
}

export interface FieldTripCandidateRow extends QueryResultRow {
  enrollment_id: string;
  given_name: string;
  family_name: string;
  program_title: string;
}

export interface ReleasableRecordRow extends QueryResultRow {
  issuance_id: string;
  kind: string;
  issued_at: Date;
  learner_name: string;
  recipients: { personId: string; name: string; purpose: string }[];
}

export interface DiplomaCandidateRow extends QueryResultRow {
  decision_id: string;
  student_record_id: string;
  student_number: string;
  student_name: string;
  decided_at: Date;
}

export interface DiplomaRow extends QueryResultRow {
  issuance_id: string;
  student_record_id: string;
  student_number: string;
  student_name: string;
  issued_at: Date;
  snapshot: unknown;
  state: string;
}

export interface AcademicYearRow extends QueryResultRow {
  year_id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  state: string;
  term_count: number;
  grading_period_count: number;
}

export function listFieldTrips(sql: Sql, operationId: string) {
  return sql.query<FieldTripRow>(
    `SELECT trip_id, title, destination, state, starts_at, ends_at,
            permission_text, permission_version, invited, confirmed
     FROM becomuna_auth.list_operation_field_trips($1)`,
    [operationId],
  );
}

export function getFieldTrip(sql: Sql, tripId: string) {
  return sql.query<FieldTripDetailRow>(
    `SELECT trip_id, operation_id, title, destination, state, starts_at, ends_at,
            permission_text, permission_version, can_manage
     FROM becomuna_auth.get_field_trip($1)`,
    [tripId],
  );
}

export function listFieldTripParticipants(sql: Sql, tripId: string) {
  return sql.query<FieldTripParticipantRow>(
    `SELECT participant_id, enrollment_id, learner_id, given_name, family_name, state, consent_id
     FROM becomuna_auth.list_field_trip_participants($1)`,
    [tripId],
  );
}

export function listMyFieldTrips(sql: Sql) {
  return sql.query<MyFieldTripRow>(
    `SELECT trip_id, participant_id, learner_id, given_name, family_name, title, destination, trip_state,
            participant_state, starts_at, ends_at, permission_text, permission_version, can_decide
     FROM becomuna_auth.list_my_field_trips()`,
  );
}

export function proposeFieldTrip(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    tripId: string;
    operationId: string;
    title: string;
    destination: string;
    startsAt: string;
    endsAt: string;
    permissionText: string;
    permissionVersion: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.propose_field_trip($1,$2,$3,$4,$5,$6,$7::timestamptz,$8::timestamptz,$9,$10) AS id`,
    [
      input.sessionId,
      input.digest,
      input.tripId,
      input.operationId,
      input.title,
      input.destination,
      input.startsAt,
      input.endsAt,
      input.permissionText,
      input.permissionVersion,
    ],
  );
}

export function authorizeFieldTrip(
  sql: Sql,
  input: { sessionId: string; digest: string; tripId: string },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.authorize_field_trip($1,$2,$3) AS id`,
    [input.sessionId, input.digest, input.tripId],
  );
}

export function inviteFieldTripParticipant(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    participantId: string;
    tripId: string;
    enrollmentId: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.invite_field_trip_participant($1,$2,$3,$4,$5) AS id`,
    [
      input.sessionId,
      input.digest,
      input.participantId,
      input.tripId,
      input.enrollmentId,
    ],
  );
}

export function decideFieldTripPermission(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    participantId: string;
    decision: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.decide_field_trip_permission($1,$2,$3,$4) AS id`,
    [input.sessionId, input.digest, input.participantId, input.decision],
  );
}

export function recordFieldTripAttendance(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    attendanceId: string;
    participantId: string;
    state: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.record_field_trip_attendance($1,$2,$3,$4,$5) AS id`,
    [
      input.sessionId,
      input.digest,
      input.attendanceId,
      input.participantId,
      input.state,
    ],
  );
}

export function completeFieldTrip(
  sql: Sql,
  input: { sessionId: string; digest: string; tripId: string },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.complete_field_trip($1,$2,$3) AS id`,
    [input.sessionId, input.digest, input.tripId],
  );
}

export function listEnrichmentSeasons(sql: Sql, operationId: string | null) {
  return sql.query<EnrichmentSeasonRow>(
    `SELECT program_id, title, blueprint_code, deployment_id, deployment_name,
            class_id, class_title, registration_open
     FROM becomuna_auth.list_enrichment_seasons($1)`,
    [operationId],
  );
}

export function requestCourseChange(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    requestId: string;
    learnerId: string;
    kind: string;
    classId: string;
    classEnrollmentId: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.request_course_change($1,$2,$3,$4,$5,$6,$7) AS id`,
    [
      input.sessionId,
      input.digest,
      input.requestId,
      input.learnerId,
      input.kind,
      input.classId,
      input.classEnrollmentId,
    ],
  );
}

export function listCourseChanges(
  sql: Sql,
  operationId: string | null,
  mine: boolean,
) {
  return sql.query<CourseChangeRow>(
    `SELECT request_id, learner_id, given_name, family_name, kind, class_id,
            class_enrollment_id, class_title, guardian_state, state, created_at, can_approve
     FROM becomuna_auth.list_course_change_requests($1,$2)`,
    [operationId, mine],
  );
}

export function getCourseChange(sql: Sql, requestId: string) {
  return sql.query<CourseChangeDetailRow>(
    `SELECT request_id, operation_id, learner_id, kind, class_id,
            class_enrollment_id, guardian_state, state, admission_offer_id
     FROM becomuna_auth.get_course_change_request($1)`,
    [requestId],
  );
}

export function decideGuardianCourseChange(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    requestId: string;
    decision: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.decide_guardian_course_change($1,$2,$3,$4) AS id`,
    [input.sessionId, input.digest, input.requestId, input.decision],
  );
}

export function decideCourseChange(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    requestId: string;
    decision: string;
    reason: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.decide_course_change($1,$2,$3,$4,$5) AS id`,
    [
      input.sessionId,
      input.digest,
      input.requestId,
      input.decision,
      input.reason,
    ],
  );
}

/** Places a learner in the class of a request staff approved. The reason lets
 * them in where the program has a registration policy. */
export async function enrollClass(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    personId: string;
    classId: string;
    enrollmentId: string;
    classEnrollmentId: string;
    creditMode: string;
    offerId: string | null;
    reason: string;
  },
) {
  const placing = await hasDatabaseFunction(
    sql,
    'becomuna_auth.place_in_class(uuid,text,uuid,uuid,uuid,uuid,text,uuid,uuid,text)',
  );
  return sql.query<{ class_enrollment_id: string }>(
    `SELECT class_enrollment_id
     FROM becomuna_auth.${
       placing
         ? 'place_in_class($1,$2,$3,$4,$5,$6,$7,$8,NULL,$9)'
         : 'enroll_class($1,$2,$3,$4,$5,$6,$7,$8,NULL)'
     }`,
    [
      input.sessionId,
      input.digest,
      input.personId,
      input.classId,
      input.enrollmentId,
      input.classEnrollmentId,
      input.creditMode,
      input.offerId,
      ...(placing ? [input.reason] : []),
    ],
  );
}

export function withdrawClassEnrollment(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    classEnrollmentId: string;
    promotedId: string;
  },
) {
  return sql.query<{ class_enrollment_id: string }>(
    `SELECT class_enrollment_id
     FROM becomuna_auth.withdraw_class_enrollment($1,$2,$3,$4)`,
    [input.sessionId, input.digest, input.classEnrollmentId, input.promotedId],
  );
}

export function requestRecordsTransfer(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    requestId: string;
    operationId: string | null;
    learnerId: string;
    destinationName: string;
    destinationEmail: string | null;
    lastDay: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.request_records_transfer($1,$2,$3,$4,$5,$6,$7,$8::date) AS id`,
    [
      input.sessionId,
      input.digest,
      input.requestId,
      input.operationId,
      input.learnerId,
      input.destinationName,
      input.destinationEmail,
      input.lastDay,
    ],
  );
}

export function listRecordsTransfers(
  sql: Sql,
  operationId: string | null,
  mine: boolean,
) {
  return sql.query<RecordsTransferRow>(
    `SELECT request_id, learner_id, given_name, family_name, destination_name,
            destination_email, last_day::text AS last_day, state, transcript_id, created_at,
            transcripts
     FROM becomuna_auth.list_records_transfer_requests($1,$2)`,
    [operationId, mine],
  );
}

export function completeRecordsTransfer(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    requestId: string;
    transcriptId: string;
    deliveryMethod: string;
    receipt: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.complete_records_transfer($1,$2,$3,$4,$5,$6) AS id`,
    [
      input.sessionId,
      input.digest,
      input.requestId,
      input.transcriptId,
      input.deliveryMethod,
      input.receipt,
    ],
  );
}

export function authorizeCredentialRelease(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    releaseId: string;
    issuanceId: string;
    recipientId: string;
    purpose: string;
    expiresAt: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.authorize_credential_release($1,$2,$3,$4,$5,$6,$7::timestamptz) AS id`,
    [
      input.sessionId,
      input.digest,
      input.releaseId,
      input.issuanceId,
      input.recipientId,
      input.purpose,
      input.expiresAt,
    ],
  );
}

export function revokeCredentialRelease(
  sql: Sql,
  input: { sessionId: string; digest: string; releaseId: string },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.revoke_credential_release($1,$2,$3) AS id`,
    [input.sessionId, input.digest, input.releaseId],
  );
}

export function listCredentialReleases(sql: Sql, operationId: string) {
  return sql.query<CredentialReleaseRow>(
    `SELECT release_id, issuance_id, kind, learner_name, recipient_id, recipient_name,
            purpose, state, expires_at, created_at
     FROM becomuna_auth.list_credential_releases($1)`,
    [operationId],
  );
}

export function listMyCredentialReleases(sql: Sql) {
  return sql.query<MyCredentialReleaseRow>(
    `SELECT release_id, issuance_id, kind, purpose, state, expires_at, can_open
     FROM becomuna_auth.list_my_credential_releases()`,
  );
}

export function openCredentialRelease(
  sql: Sql,
  input: { sessionId: string; digest: string; releaseId: string },
) {
  return sql.query<OpenedCredentialRow>(
    `SELECT access_id, kind, issued_at, issuer_name, snapshot
     FROM becomuna_auth.open_credential_release($1,$2,$3)`,
    [input.sessionId, input.digest, input.releaseId],
  );
}

export function listCredentialReleaseAccess(sql: Sql, releaseId: string) {
  return sql.query<CredentialAccessRow>(
    `SELECT access_id, actor_id, actor_name, action, created_at
     FROM becomuna_auth.list_credential_release_access($1)`,
    [releaseId],
  );
}

export function submitGuardianHealthUpdate(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    updateId: string;
    operationId: string | null;
    learnerId: string;
    details: unknown;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.submit_guardian_health_update($1,$2,$3,$4,$5,$6::jsonb) AS id`,
    [
      input.sessionId,
      input.digest,
      input.updateId,
      input.operationId,
      input.learnerId,
      JSON.stringify(input.details),
    ],
  );
}

export function listGuardianHealthUpdates(
  sql: Sql,
  operationId: string | null,
  mine: boolean,
) {
  return sql.query<HealthUpdateRow>(
    `SELECT update_id, learner_id, given_name, family_name, details, state, created_at, decision_note
     FROM becomuna_auth.list_guardian_health_updates($1,$2)`,
    [operationId, mine],
  );
}

export function decideGuardianHealthUpdate(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    updateId: string;
    decision: string;
    note: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.decide_guardian_health_update($1,$2,$3,$4,$5) AS id`,
    [input.sessionId, input.digest, input.updateId, input.decision, input.note],
  );
}

export function issueDiploma(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    issuanceId: string;
    studentRecordId: string;
    decisionId: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.issue_diploma($1,$2,$3,$4,$5) AS id`,
    [
      input.sessionId,
      input.digest,
      input.issuanceId,
      input.studentRecordId,
      input.decisionId,
    ],
  );
}

export function listDiplomas(sql: Sql, operationId: string) {
  return sql.query<DiplomaRow>(
    `SELECT issuance_id, student_record_id, student_number, student_name, issued_at, snapshot, state
     FROM becomuna_auth.list_diplomas($1)`,
    [operationId],
  );
}

export function revokeDiploma(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    revocationId: string;
    issuanceId: string;
    reason: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.revoke_diploma($1,$2,$3,$4,$5) AS id`,
    [
      input.sessionId,
      input.digest,
      input.revocationId,
      input.issuanceId,
      input.reason,
    ],
  );
}

export function listPublicWebsiteInquiryForms(sql: Sql, hostname: string) {
  return sql.query<{
    form_id: string;
    version_id: string;
    kind: string;
    consent_text: string | null;
  }>(
    `SELECT form_id, version_id, kind, consent_text
     FROM becomuna_auth.list_public_website_inquiry_forms($1)`,
    [hostname],
  );
}

export function submitPublicWebsiteInquiry(
  sql: Sql,
  input: {
    submissionId: string;
    hostname: string;
    formId: string;
    versionId: string;
    name: string;
    email: string;
    message: string;
  },
) {
  return sql.query<{ id: string; submitted_at: Date }>(
    `SELECT id, submitted_at
     FROM becomuna_auth.submit_public_website_inquiry($1,$2,$3,$4,$5,$6,$7)`,
    [
      input.submissionId,
      input.hostname,
      input.formId,
      input.versionId,
      input.name,
      input.email,
      input.message,
    ],
  );
}

export function listWebsiteInquiries(sql: Sql, operationId: string) {
  return sql.query<{
    submission_id: string;
    submitted_at: Date;
    name: string;
    email: string;
    message: string;
    kind: string;
  }>(
    `SELECT submission_id, submitted_at, name, email, message, kind
     FROM becomuna_auth.list_website_inquiries($1)`,
    [operationId],
  );
}

export function listPublicEnrichmentSeasons(sql: Sql, hostname: string) {
  return sql.query<{
    program_id: string;
    title: string;
    blueprint_code: string;
    deployment_id: string;
    deployment_name: string;
    class_id: string;
    class_title: string;
    registration_open: boolean;
  }>(
    `SELECT program_id, title, blueprint_code, deployment_id, deployment_name,
            class_id, class_title, registration_open
     FROM becomuna_auth.list_public_enrichment_seasons($1)`,
    [hostname],
  );
}

export function listMyFavoriteSites(sql: Sql) {
  return sql.query<{
    site_id: string;
    site_name: string;
    organization_name: string;
  }>(
    `SELECT site_id, site_name, organization_name
     FROM becomuna_auth.list_my_favorite_sites()`,
  );
}

export function setMyFavoriteSite(sql: Sql, siteId: string, favorite: boolean) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.set_my_favorite_site($1,$2) AS id`,
    [siteId, favorite],
  );
}

export function listMySiteContactShares(sql: Sql) {
  return sql.query<{
    share_id: string;
    site_id: string;
    site_name: string;
    purpose: string;
    state: string;
  }>(
    `SELECT share_id, site_id, site_name, purpose, state
     FROM becomuna_auth.list_my_site_contact_shares()`,
  );
}

export function decideMySiteContactShare(
  sql: Sql,
  input: {
    shareId: string;
    siteId: string;
    purpose: string;
    decision: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.decide_my_site_contact_share($1,$2,$3,$4) AS id`,
    [input.shareId, input.siteId, input.purpose, input.decision],
  );
}

export function listAcademicYears(sql: Sql, operationId: string) {
  return sql.query<AcademicYearRow>(
    `SELECT year_id, name, starts_on::text AS starts_on, ends_on::text AS ends_on,
            state, term_count, grading_period_count
     FROM becomuna_auth.list_academic_years($1)`,
    [operationId],
  );
}

export function activateAcademicYear(
  sql: Sql,
  input: { sessionId: string; digest: string; yearId: string },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.activate_academic_year($1,$2,$3) AS id`,
    [input.sessionId, input.digest, input.yearId],
  );
}

export function createSchoolGradingPeriod(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    operationId: string;
    periodId: string;
    termId: string;
    code: string;
    title: string;
    startsOn: string;
    endsOn: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.create_school_grading_period($1,$2,$3,$4,$5,$6,$7,$8::date,$9::date) AS id`,
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.periodId,
      input.termId,
      input.code,
      input.title,
      input.startsOn,
      input.endsOn,
    ],
  );
}

export function listCourseChangeClasses(sql: Sql, learnerId: string) {
  return sql.query<CourseChangeClassRow>(
    `SELECT class_id, class_title, program_title, placed
     FROM becomuna_auth.list_course_change_classes($1)`,
    [learnerId],
  );
}

export function listFieldTripCandidates(sql: Sql, tripId: string) {
  return sql.query<FieldTripCandidateRow>(
    `SELECT enrollment_id, given_name, family_name, program_title
     FROM becomuna_auth.list_field_trip_candidates($1)`,
    [tripId],
  );
}

export function listReleasableRecords(sql: Sql, operationId: string) {
  return sql.query<ReleasableRecordRow>(
    `SELECT issuance_id, kind, issued_at, learner_name, recipients
     FROM becomuna_auth.list_releasable_records($1)`,
    [operationId],
  );
}

export function listDiplomaCandidates(sql: Sql, operationId: string) {
  return sql.query<DiplomaCandidateRow>(
    `SELECT decision_id, student_record_id, student_number, student_name, decided_at
     FROM becomuna_auth.list_diploma_candidates($1)`,
    [operationId],
  );
}

export function listMyHomeSites(sql: Sql) {
  return sql.query<{
    person_id: string;
    given_name: string;
    family_name: string;
    is_self: boolean;
    site_id: string | null;
    site_name: string | null;
    organization_name: string | null;
  }>(
    `SELECT person_id, given_name, family_name, is_self, site_id, site_name, organization_name
     FROM becomuna_auth.list_my_home_sites()`,
  );
}

export function searchHomeSites(sql: Sql, query: string) {
  return sql.query<{
    site_id: string;
    site_name: string;
    organization_name: string;
    locality: string | null;
  }>(
    `SELECT site_id, site_name, organization_name, locality
     FROM becomuna_auth.search_home_sites($1)`,
    [query],
  );
}

export function setHomeSite(
  sql: Sql,
  actor: { sessionId: string; digest: string },
  personId: string,
  siteId: string | null,
) {
  return sql.query<{ id: string | null }>(
    `SELECT becomuna_auth.set_home_site($1,$2,$3,$4) AS id`,
    [actor.sessionId, actor.digest, personId, siteId],
  );
}

export function listMyRelatedSites(sql: Sql) {
  return sql.query<{
    site_id: string;
    site_name: string;
    organization_name: string;
    relationship: string;
  }>(
    `SELECT site_id, site_name, organization_name, relationship
     FROM becomuna_auth.list_my_related_sites()`,
  );
}
