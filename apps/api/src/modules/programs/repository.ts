import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';
import { hasDatabaseFunction } from '../../foundation/installed-function.js';
import {
  hasCourseDetails,
  writeLessonFacilitatorGuide,
} from './lesson-details.js';

export interface ProgramRow extends QueryResultRow {
  id: string;
  title: string;
  status: string;
  publisher_id: string;
}

export interface OfferingRow extends QueryResultRow {
  offering_id: string;
  offering_version_id: string;
  program_id: string;
  title: string;
  status: string;
  version_state: string;
  revision: number;
  credit_eligible: boolean;
}

export interface DeploymentRow extends QueryResultRow {
  id: string;
  name: string;
  state: string;
  operation_id: string;
  offering_version_id: string;
}

export interface DeploymentDetailRow extends DeploymentRow {
  offering_id: string;
  program_id: string;
  credit_eligible: boolean;
  authorization_state: string | null;
  starts_at: Date | null;
  ends_at: Date | null;
  timezone: string | null;
}

export interface DeploymentClassRow extends QueryResultRow {
  id: string;
  title: string;
  state: string;
  delivery_mode: string;
  capacity: number | null;
  session_count: number;
}

export interface RegistrationRow extends QueryResultRow {
  class_id: string;
  title: string;
  delivery_mode: string;
  state: string;
  capacity: number | null;
  occupied: number;
  held: number;
  remaining: number | null;
  window_id: string | null;
  window_state: string | null;
  audience: string | null;
  credit_eligible: boolean;
  entitlement_required: boolean;
  session_count: number;
}

export interface RegistrationPlacement {
  classEnrollmentId: string;
  enrollmentId: string;
  state: string;
  creditMode: string;
  consentId: string | null;
}

interface RegistrationReservation {
  reservationId: string;
  state: string;
  expiresAt: string;
  classEnrollmentId: string | null;
  unexpiredHold: boolean;
}

export interface RegistrationWaitlist {
  waitlistId: string;
  windowId: string;
  state: string;
  queuedAt: string;
  creditMode: string | null;
  admissionOfferId: string | null;
  repeatAuthorizationId: string | null;
  reservations: RegistrationReservation[];
}

export interface RegistrationReadbackRow extends QueryResultRow {
  class_id: string;
  person_id: string;
  window_id: string | null;
  consent_version: string | null;
  consent_text: string | null;
  consent_digest: string | null;
  current_consent_id: string | null;
  enrollment_placements: RegistrationPlacement[];
  waitlist_entries: RegistrationWaitlist[];
}

export interface CurriculumRow extends QueryResultRow {
  class_id: string;
  course_version_id: string;
  course_title: string;
  adoption_id: string;
  class_adoption_id: string;
  pinned: boolean;
  withdrawn: boolean;
}

export interface PlacementRow extends QueryResultRow {
  enrollment_id: string;
  deployment_id: string;
  class_enrollment_id: string;
  class_id: string;
  state: string;
  credit_mode: string;
}

export interface StaffClassEnrollmentRow extends PlacementRow {
  person_id: string;
  learner_name: string;
  class_title: string;
  deployment_name: string;
}

export interface AdmissionApplicationRow extends QueryResultRow {
  application_id: string;
  deployment_id: string;
  person_id: string;
  application_state: string;
  submitted_at: Date | null;
  decision: string | null;
  decided_at: Date | null;
  offer_id: string | null;
  offer_state: string | null;
  offer_expires_at: Date | null;
}

export interface RegistrarAdmissionRow extends AdmissionApplicationRow {
  deployment_name: string;
  given_name: string;
  family_name: string;
  decision_reason: string | null;
}

interface Command {
  sessionId: string;
  digest: string;
}

export function programs(sql: Sql, limit: number, after: string | null) {
  return sql.query<ProgramRow>(
    `SELECT id, title, status, publisher_id
     FROM becomuna_auth.visible_programs($1, $2)`,
    [limit, after],
  );
}

export function offerings(sql: Sql, limit: number, after: string | null) {
  return sql.query<OfferingRow>(
    `SELECT offering_id, offering_version_id, program_id, title, status, version_state,
            revision, credit_eligible
     FROM becomuna_auth.visible_offerings($1, $2)`,
    [limit, after],
  );
}

export function deployments(sql: Sql, limit: number, after: string | null) {
  return sql.query<DeploymentRow>(
    `SELECT id, name, state, operation_id, offering_version_id
     FROM becomuna_auth.visible_deployments($1, $2)`,
    [limit, after],
  );
}

export function deployment(sql: Sql, deploymentId: string) {
  return sql.query<DeploymentDetailRow>(
    `SELECT id, name, state, operation_id, offering_version_id, offering_id, program_id,
            credit_eligible, authorization_state, starts_at, ends_at, timezone
     FROM becomuna_auth.deployment_detail($1)`,
    [deploymentId],
  );
}

/** Whether people apply to a program and can now. Undefined on a database
 * without the admission-to-class migration. */
export async function deploymentAdmission(sql: Sql, deploymentId: string) {
  if (
    !(await hasDatabaseFunction(
      sql,
      'becomuna_auth.deployment_admission(uuid)',
    ))
  )
    return undefined;
  const { rows } = await sql.query<{
    takes_applications: boolean;
    applications_open: boolean;
  }>('SELECT * FROM becomuna_auth.deployment_admission($1)', [deploymentId]);
  return rows[0];
}

/** When a program takes applications. Undefined on a database without the
 * deadlines migration. */
export async function applicationDates(sql: Sql, deploymentId: string) {
  if (
    !(await hasDatabaseFunction(sql, 'becomuna_auth.application_window(uuid)'))
  )
    return undefined;
  const { rows } = await sql.query<{
    opens_at: Date | null;
    closes_at: Date | null;
    revision: number;
    time_zone: string;
  }>('SELECT * FROM becomuna_auth.application_window($1)', [deploymentId]);
  return rows[0];
}

/** When a class takes registrations. Undefined on a database without the
 * deadlines migration. */
export async function registrationDates(sql: Sql, classId: string) {
  if (
    !(await hasDatabaseFunction(
      sql,
      'becomuna_auth.class_registration_dates(uuid)',
    ))
  )
    return undefined;
  const { rows } = await sql.query<{
    opens_at: Date | null;
    closes_at: Date | null;
    time_zone: string;
  }>('SELECT * FROM becomuna_auth.class_registration_dates($1)', [classId]);
  return rows[0];
}

/** When and where a class meets, as the database answers it. */
export interface ClassMeetings {
  timeZone: string;
  startsAt: string | null;
  endsAt: string | null;
  nextStartsAt: string | null;
  sessions: number;
  times: {
    weekday: number;
    startTime: string;
    endTime: string;
    sessions: number;
  }[];
  timesComplete: boolean;
  places: { name: string; town: string | null; address: string | null }[];
}

const moment = (at: string | null) => (at ? new Date(at).toISOString() : null);
const meetingMoments = <T extends ClassMeetings>(meetings: T): T => ({
  ...meetings,
  startsAt: moment(meetings.startsAt),
  endsAt: moment(meetings.endsAt),
  nextStartsAt: moment(meetings.nextStartsAt),
});

/** When and where a class meets. Undefined on a database without the
 * first-program migration. */
export async function classMeetings(sql: Sql, classId: string) {
  if (!(await hasDatabaseFunction(sql, 'becomuna_auth.class_meetings(uuid)')))
    return undefined;
  const { rows } = await sql.query<{
    meetings: (ClassMeetings & { finishBy: string | null }) | null;
  }>('SELECT becomuna_auth.class_meetings($1) AS meetings', [classId]);
  const meetings = rows[0]?.meetings;
  return meetings
    ? { ...meetingMoments(meetings), finishBy: moment(meetings.finishBy) }
    : undefined;
}

/** The same for every class an offering lists. */
export async function deploymentClassMeetings(sql: Sql, deploymentId: string) {
  if (
    !(await hasDatabaseFunction(
      sql,
      'becomuna_auth.deployment_class_meetings(uuid)',
    ))
  )
    return new Map<string, ClassMeetings>();
  const { rows } = await sql.query<{
    class_id: string;
    meetings: ClassMeetings;
  }>(
    'SELECT class_id, meetings FROM becomuna_auth.deployment_class_meetings($1)',
    [deploymentId],
  );
  return new Map(
    rows.map((row) => [row.class_id, meetingMoments(row.meetings)]),
  );
}

/** The classes people can join from a program's live public page. */
export async function publicProgramClasses(sql: Sql, programId: string) {
  if (
    !(await hasDatabaseFunction(
      sql,
      'becomuna_auth.public_program_classes(uuid)',
    ))
  )
    return [];
  const { rows } = await sql.query<{
    deployment_id: string;
    class_id: string;
    title: string;
    delivery_mode: string;
    meetings: ClassMeetings;
    total: number;
  }>(
    `SELECT deployment_id, class_id, title, delivery_mode, meetings, total
     FROM becomuna_auth.public_program_classes($1)`,
    [programId],
  );
  return rows.map((row) => ({
    ...row,
    meetings: meetingMoments(row.meetings),
  }));
}

export function deploymentClasses(sql: Sql, deploymentId: string) {
  return sql.query<DeploymentClassRow>(
    `SELECT id, title, state, delivery_mode, capacity, session_count
     FROM becomuna_auth.deployment_classes($1)`,
    [deploymentId],
  );
}

export function registration(sql: Sql, classId: string) {
  return sql.query<RegistrationRow>(
    `SELECT class_id, title, delivery_mode, state, capacity, occupied, held, remaining,
            window_id, window_state, audience, credit_eligible, entitlement_required, session_count
     FROM becomuna_auth.class_registration($1)`,
    [classId],
  );
}

export function registrationReadback(
  sql: Sql,
  classId: string,
  personId: string,
) {
  return sql.query<RegistrationReadbackRow>(
    `SELECT class_id, person_id, window_id, consent_version, consent_text,
            consent_digest, current_consent_id, enrollment_placements, waitlist_entries
     FROM becomuna_auth.class_registration_readback($1, $2)`,
    [classId, personId],
  );
}

/** How a class relates to applying, for the person registering. Undefined on
 * a database without the admission-to-class migration. */
export async function classAdmission(
  sql: Sql,
  classId: string,
  personId: string,
) {
  if (
    !(await hasDatabaseFunction(
      sql,
      'becomuna_auth.class_admission(uuid,uuid)',
    ))
  )
    return undefined;
  const { rows } = await sql.query<{
    deployment_id: string;
    takes_applications: boolean;
    accepted_offer_id: string | null;
  }>('SELECT * FROM becomuna_auth.class_admission($1,$2)', [classId, personId]);
  return rows[0];
}

export function curriculum(sql: Sql, classId: string) {
  return sql.query<CurriculumRow>(
    `SELECT class_id, course_version_id, course_title, adoption_id, class_adoption_id, pinned, withdrawn
     FROM becomuna_auth.class_curriculum($1)`,
    [classId],
  );
}

/** The language of a class; English until migration 0295 records it. */
export async function classLanguage(sql: Sql, classId: string) {
  if (!(await hasCourseDetails(sql))) return 'en';
  const { rows } = await sql.query<{ language: string | null }>(
    'SELECT becomuna_auth.class_language($1) AS language',
    [classId],
  );
  return rows[0]?.language ?? 'en';
}

export function placements(sql: Sql, limit: number, after: string | null) {
  return sql.query<PlacementRow>(
    `SELECT enrollment_id, deployment_id, class_enrollment_id, class_id, state, credit_mode
     FROM becomuna_auth.my_enrollment_placements($1, $2)`,
    [limit, after],
  );
}

/** Class enrollments of an organization, for its enrollment and site staff. */
export function staffClassEnrollments(
  sql: Sql,
  organizationId: string,
  operationId: string | null,
  siteId: string | null,
  limit: number,
  after: string | null,
) {
  return sql.query<StaffClassEnrollmentRow>(
    `SELECT class_enrollment_id, enrollment_id, person_id, learner_name,
            class_id, class_title, deployment_id, deployment_name, state,
            credit_mode
     FROM becomuna_auth.staff_class_enrollments($1,$2,$3,$4,$5)`,
    [organizationId, operationId, siteId, limit, after],
  );
}

export function admissionApplications(
  sql: Sql,
  deploymentId: string,
  personId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<AdmissionApplicationRow>(
    `SELECT application_id, deployment_id, person_id, application_state,
            submitted_at, decision, decided_at, offer_id, offer_state, offer_expires_at
     FROM becomuna_auth.admission_application_readback($1,$2,$3,$4)`,
    [deploymentId, personId, limit, after],
  );
}

export function admissionApplicationDetail(sql: Sql, applicationId: string) {
  return sql.query<AdmissionApplicationRow>(
    `SELECT application_id, deployment_id, person_id, application_state,
            submitted_at, decision, decided_at, offer_id, offer_state, offer_expires_at
     FROM becomuna_auth.admission_application_detail($1)`,
    [applicationId],
  );
}

export function registrarAdmissionQueue(
  sql: Sql,
  operationId: string,
  deploymentId: string | null,
  limit: number,
  after: string | null,
) {
  return sql.query<RegistrarAdmissionRow>(
    `SELECT application_id, deployment_id, deployment_name, person_id,
            given_name, family_name, application_state, submitted_at,
            decision, decided_at, decision_reason, offer_id, offer_state,
            offer_expires_at
     FROM becomuna_auth.registrar_admission_queue($1,$2,$3,$4)`,
    [operationId, deploymentId, limit, after],
  );
}

type PublishedOfferingRow = {
  program_id: string;
  program_version_id: string;
  offering_id: string;
  offering_version_id: string;
  offering_status: string;
  version_state: string;
  credit_eligible: boolean;
  registration_open: boolean;
};

export function publishOffering(
  sql: Sql,
  input: Command & {
    operationId: string;
    programId: string;
    programVersionId: string;
    offeringId: string;
    offeringVersionId: string;
    programTitle: string;
    offeringTitle: string;
    description: string;
    revision: number;
    creditEligible: boolean;
    courseVersionIds?: readonly string[];
  },
) {
  const values = [
    input.sessionId,
    input.digest,
    input.operationId,
    input.programId,
    input.programVersionId,
    input.offeringId,
    input.offeringVersionId,
    input.programTitle,
    input.offeringTitle,
    input.description,
    input.revision,
    input.creditEligible,
  ];
  if (input.courseVersionIds !== undefined) {
    return sql.query<PublishedOfferingRow>(
      `SELECT program_id, program_version_id, offering_id, offering_version_id, offering_status,
              version_state, credit_eligible, registration_open
       FROM becomuna_auth.publish_offering($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::uuid[])`,
      [...values, input.courseVersionIds],
    );
  }
  return sql.query<PublishedOfferingRow>(
    `SELECT program_id, program_version_id, offering_id, offering_version_id, offering_status,
            version_state, credit_eligible, registration_open
     FROM becomuna_auth.publish_offering($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    values,
  );
}

export function recordDeliverySites(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    operationId: string;
    deploymentId: string;
    siteIds: readonly string[];
  },
) {
  return sql.query(
    'SELECT becomuna_auth.record_delivery_sites($1,$2,$3,$4,$5)',
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.deploymentId,
      input.siteIds,
    ],
  );
}

export function deployOffering(
  sql: Sql,
  input: Command & {
    operationId: string;
    offeringVersionId: string;
    deploymentId: string;
    authorizationId: string | null;
    name: string;
    startsAt: Date;
    endsAt: Date;
  },
) {
  return sql.query<{
    deployment_id: string;
    deployment_state: string;
    offering_version_id: string;
    authorization_id: string;
    authorization_state: string;
  }>(
    `SELECT deployment_id, deployment_state, offering_version_id, authorization_id, authorization_state
     FROM becomuna_auth.deploy_offering($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.offeringVersionId,
      input.deploymentId,
      input.authorizationId,
      input.name,
      input.startsAt,
      input.endsAt,
    ],
  );
}

/** The first registration policy of a program that was just offered. */
export function chooseRegistrationPolicy(
  sql: Sql,
  input: Command & { deploymentId: string; policy: string },
) {
  return sql.query(
    'SELECT becomuna_auth.set_registration_policy($1,$2,$3,0,$4,NULL)',
    [input.sessionId, input.digest, input.deploymentId, input.policy],
  );
}

export function placeClass(
  sql: Sql,
  input: Command & {
    deploymentId: string;
    classId: string;
    title: string;
    deliveryMode: string;
    capacity: number | null;
    startsAt: Date | null;
    endsAt: Date | null;
    sessionCount: number;
    sessionIds: string[];
    eventIds: string[];
  },
) {
  return sql.query<{
    class_id: string;
    deployment_id: string;
    delivery_mode: string;
    session_count: number;
    state: string;
    capacity: number | null;
  }>(
    `SELECT class_id, deployment_id, delivery_mode, session_count, state, capacity
     FROM becomuna_auth.place_class($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      input.sessionId,
      input.digest,
      input.deploymentId,
      input.classId,
      input.title,
      input.deliveryMode,
      input.capacity,
      input.startsAt,
      input.endsAt,
      input.sessionCount,
      input.sessionIds,
      input.eventIds,
    ],
  );
}

export function setRegistration(
  sql: Sql,
  input: Command & {
    classId: string;
    windowId: string;
    commandId: string;
    open: boolean;
    audience: string;
    dates?: { opensAt: string | null; closesAt: string | null } | undefined;
  },
) {
  const { dates } = input;
  return sql.query<{
    window_id: string;
    class_id: string;
    state: string;
    audience: string;
    offering_status: string;
  }>(
    dates
      ? `SELECT window_id, class_id, state, audience, offering_status
         FROM becomuna_auth.set_registration_dates($1,$2,$3,$4,$5,$6,$8,$9,$7)`
      : `SELECT window_id, class_id, state, audience, offering_status
         FROM becomuna_auth.set_registration_command($1,$2,$3,$4,$5,$6,$7)`,
    [
      input.sessionId,
      input.digest,
      input.classId,
      input.windowId,
      input.open,
      input.audience,
      input.commandId,
      ...(dates ? [dates.opensAt, dates.closesAt] : []),
    ],
  );
}

export function saveApplicationDraft(
  sql: Sql,
  input: Command & {
    deploymentId: string;
    applicationId: string;
    personId: string;
  },
) {
  return sql.query<{
    application_id: string;
    deployment_id: string;
    person_id: string;
    state: string;
  }>(
    `SELECT application_id, deployment_id, person_id, state
     FROM becomuna_auth.save_application_draft($1,$2,$3,$4,$5)`,
    [
      input.sessionId,
      input.digest,
      input.deploymentId,
      input.applicationId,
      input.personId,
    ],
  );
}

export function submitApplication(
  sql: Sql,
  input: Command & {
    deploymentId: string;
    applicationId: string;
    personId: string;
  },
) {
  return sql.query<{
    application_id: string;
    deployment_id: string;
    person_id: string;
    state: string;
  }>(
    `SELECT application_id, deployment_id, person_id, state
     FROM becomuna_auth.submit_application($1,$2,$3,$4,$5)`,
    [
      input.sessionId,
      input.digest,
      input.deploymentId,
      input.applicationId,
      input.personId,
    ],
  );
}

export function withdrawApplication(
  sql: Sql,
  input: Command & { applicationId: string },
) {
  return sql.query<{
    application_id: string;
    deployment_id: string;
    person_id: string;
    state: string;
  }>(
    `SELECT application_id, deployment_id, person_id, state
     FROM becomuna_auth.withdraw_application($1,$2,$3)`,
    [input.sessionId, input.digest, input.applicationId],
  );
}

export function markApplicationUnderReview(
  sql: Sql,
  input: Command & { applicationId: string },
) {
  return sql.query<{
    application_id: string;
    deployment_id: string;
    person_id: string;
    state: string;
  }>(
    `SELECT application_id, deployment_id, person_id, state
     FROM becomuna_auth.mark_application_under_review($1,$2,$3)`,
    [input.sessionId, input.digest, input.applicationId],
  );
}

export interface AdmissionReviewItemRow extends QueryResultRow {
  item_id: string;
  item_kind: string;
  audience: string;
  body: string;
  state: string;
  created_at: Date;
  created_by: string;
  satisfied_at: Date | null;
}

export function admissionApplicationReviewItems(
  sql: Sql,
  applicationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<AdmissionReviewItemRow>(
    `SELECT item_id, item_kind, audience, body, state,
            created_at, created_by, satisfied_at
     FROM becomuna_auth.admission_application_review_readback($1,$2,$3)`,
    [applicationId, limit, after],
  );
}

export function requestAdmissionApplicationInformation(
  sql: Sql,
  input: Command & {
    applicationId: string;
    requestId: string;
    message: string;
  },
) {
  return sql.query<{
    application_id: string;
    request_id: string;
    application_state: string;
  }>(
    `SELECT application_id, request_id, application_state
     FROM becomuna_auth.request_admission_application_information($1,$2,$3,$4,$5)`,
    [
      input.sessionId,
      input.digest,
      input.applicationId,
      input.requestId,
      input.message,
    ],
  );
}

export function recordAdmissionApplicationReviewNote(
  sql: Sql,
  input: Command & {
    applicationId: string;
    noteId: string;
    audience: string;
    body: string;
  },
) {
  return sql.query<{ application_id: string; note_id: string }>(
    `SELECT application_id, note_id
     FROM becomuna_auth.record_admission_application_review_note($1,$2,$3,$4,$5,$6)`,
    [
      input.sessionId,
      input.digest,
      input.applicationId,
      input.noteId,
      input.audience,
      input.body,
    ],
  );
}

export interface AdmissionOfferConditionRow extends QueryResultRow {
  condition_id: string;
  offer_id: string;
  description: string;
  due_at: Date | null;
  state: string;
  created_by: string;
  created_at: Date;
  satisfied_at: Date | null;
  learning_requirement_id: string | null;
}

export function admissionOfferConditions(
  sql: Sql,
  offerId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<AdmissionOfferConditionRow>(
    `SELECT condition_id, offer_id, description, due_at, state,
            created_by, created_at, satisfied_at, learning_requirement_id
     FROM becomuna_auth.admission_offer_conditions_readback($1,$2,$3)`,
    [offerId, limit, after],
  );
}

export function recordAdmissionOfferCondition(
  sql: Sql,
  input: Command & {
    offerId: string;
    conditionId: string;
    description: string;
    dueAt: string | null;
    learningRequirementId: string | null;
  },
) {
  return sql.query<{ offer_id: string; condition_id: string; state: string }>(
    `SELECT offer_id, condition_id, state
     FROM becomuna_auth.record_admission_offer_condition($1,$2,$3,$4,$5,$6,$7)`,
    [
      input.sessionId,
      input.digest,
      input.offerId,
      input.conditionId,
      input.description,
      input.dueAt,
      input.learningRequirementId,
    ],
  );
}

export function transitionAdmissionOfferCondition(
  sql: Sql,
  input: Command & {
    conditionId: string;
    expectedState: string;
    nextState: string;
  },
) {
  return sql.query<{ condition_id: string; state: string }>(
    `SELECT condition_id, state
     FROM becomuna_auth.transition_admission_offer_condition($1,$2,$3,$4,$5)`,
    [
      input.sessionId,
      input.digest,
      input.conditionId,
      input.expectedState,
      input.nextState,
    ],
  );
}

export function extendAdmissionOfferExpiry(
  sql: Sql,
  input: Command & { offerId: string; expiresAt: string },
) {
  return sql.query<{ offer_id: string; offer_state: string; expires_at: Date }>(
    `SELECT offer_id, offer_state, expires_at
     FROM becomuna_auth.extend_admission_offer_expiry($1,$2,$3,$4)`,
    [input.sessionId, input.digest, input.offerId, input.expiresAt],
  );
}

export function respondAdmissionOffer(
  sql: Sql,
  input: Command & { offerId: string; response: string },
) {
  return sql.query<{
    offer_id: string;
    offer_state: string;
    application_id: string;
  }>(
    `SELECT offer_id, offer_state, application_id
     FROM becomuna_auth.respond_admission_offer($1,$2,$3,$4)`,
    [input.sessionId, input.digest, input.offerId, input.response],
  );
}

export function decideApplication(
  sql: Sql,
  input: Command & {
    applicationId: string;
    decisionId: string;
    offerId: string;
    decision: string;
    reason: string;
  },
) {
  return sql.query<{
    application_id: string;
    decision: string;
    offer_id: string | null;
    offer_state: string | null;
  }>(
    `SELECT application_id, decision, offer_id, offer_state
     FROM becomuna_auth.decide_application($1,$2,$3,$4,$5,$6,$7)`,
    [
      input.sessionId,
      input.digest,
      input.applicationId,
      input.decisionId,
      input.offerId,
      input.decision,
      input.reason,
    ],
  );
}

export function classAgePolicy(sql: Sql, classId: string) {
  return sql.query<{
    class_id: string;
    age_classification: 'adult_only' | 'minor_only' | 'all_ages' | null;
    authorized_pickup_required: boolean | null;
    can_manage: boolean;
  }>(
    `SELECT class_id, age_classification, authorized_pickup_required, can_manage
     FROM becomuna_auth.class_age_policy($1)`,
    [classId],
  );
}

export function setClassAgePolicy(
  sql: Sql,
  input: Command & {
    classId: string;
    ageClassification: string;
    authorizedPickupRequired: boolean;
    commandId: string;
  },
) {
  return sql.query<{
    class_id: string;
    age_classification: 'adult_only' | 'minor_only' | 'all_ages';
    authorized_pickup_required: boolean;
  }>(
    `SELECT class_id, age_classification, authorized_pickup_required
     FROM becomuna_auth.set_class_age_policy($1,$2,$3,$4,$5,$6)`,
    [
      input.sessionId,
      input.digest,
      input.classId,
      input.ageClassification,
      input.authorizedPickupRequired,
      input.commandId,
    ],
  );
}

export function publishRegistrationConsentPolicy(
  sql: Sql,
  input: Command & {
    classId: string;
    windowId: string;
    version: string;
    text: string;
    policyDigest: string;
    commandId: string;
  },
) {
  return sql.query<{
    window_id: string;
    class_id: string;
    consent_version: string;
    consent_digest: string;
  }>(
    `SELECT window_id, class_id, consent_version, consent_digest
     FROM becomuna_auth.publish_registration_consent_policy($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      input.sessionId,
      input.digest,
      input.classId,
      input.windowId,
      input.version,
      input.text,
      input.policyDigest,
      input.commandId,
    ],
  );
}

export function acceptEnrollmentConsent(
  sql: Sql,
  input: Command & {
    personId: string;
    classId: string;
    consentId: string;
    scopeId: string;
    version: string;
    policyDigest: string;
    accepted: boolean;
  },
) {
  return sql.query<{
    consent_id: string;
    consent_scope_id: string;
    subject_id: string;
    actor_id: string;
    policy_revision: string;
    decision: string;
    recorded_at: Date;
  }>(
    `SELECT consent_id, consent_scope_id, subject_id, actor_id, policy_revision, decision, recorded_at
     FROM becomuna_auth.accept_enrollment_consent($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      input.sessionId,
      input.digest,
      input.personId,
      input.classId,
      input.consentId,
      input.scopeId,
      input.version,
      input.policyDigest,
      input.accepted,
    ],
  );
}

export function revokeEnrollmentConsent(
  sql: Sql,
  input: Command & { priorConsentId: string; consentId: string },
) {
  return sql.query<{
    consent_id: string;
    prior_consent_id: string | null;
    subject_id: string;
    decision: string;
    is_current: boolean;
  }>(
    `SELECT consent_id, prior_consent_id, subject_id, decision, is_current
     FROM becomuna_auth.revoke_enrollment_consent($1,$2,$3,$4)`,
    [input.sessionId, input.digest, input.priorConsentId, input.consentId],
  );
}

export async function enrollClass(
  sql: Sql,
  input: Command & {
    personId: string;
    classId: string;
    enrollmentId: string;
    classEnrollmentId: string;
    creditMode: string;
    offerId: string | null;
    repeatId: string | null;
    /** Why staff place someone past the program's registration policy. */
    placementReason?: string | null;
  },
) {
  // The reason has nowhere to go on a database without registration policies,
  // which has no rule to place anyone past.
  const placing =
    input.placementReason != null &&
    (await hasDatabaseFunction(
      sql,
      'becomuna_auth.place_in_class(uuid,text,uuid,uuid,uuid,uuid,text,uuid,uuid,text)',
    ));
  return sql.query<{
    enrollment_id: string;
    class_enrollment_id: string;
    class_id: string;
    person_id: string;
    state: string;
    credit_mode: string;
    previous_id: string | null;
  }>(
    `SELECT enrollment_id, class_enrollment_id, class_id, person_id, state, credit_mode, previous_id
     FROM becomuna_auth.${
       placing
         ? 'place_in_class($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)'
         : 'enroll_class($1,$2,$3,$4,$5,$6,$7,$8,$9)'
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
      input.repeatId,
      ...(placing ? [input.placementReason] : []),
    ],
  );
}

export function holdSeat(
  sql: Sql,
  input: Command & {
    personId: string;
    classId: string;
    waitlistId: string;
    reservationId: string;
    expiresAt: Date;
    creditMode: string;
    offerId: string | null;
    repeatId: string | null;
  },
) {
  return sql.query<{
    reservation_id: string;
    waitlist_id: string | null;
    class_id: string;
    person_id: string;
    state: string;
  }>(
    `SELECT reservation_id, waitlist_id, class_id, person_id, state
     FROM becomuna_auth.hold_seat($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      input.sessionId,
      input.digest,
      input.personId,
      input.classId,
      input.waitlistId,
      input.reservationId,
      input.expiresAt,
      input.creditMode,
      input.offerId,
      input.repeatId,
    ],
  );
}

export function joinWaitlist(
  sql: Sql,
  input: Command & {
    personId: string;
    classId: string;
    waitlistId: string;
    creditMode: string;
    offerId: string | null;
    repeatId: string | null;
  },
) {
  return sql.query<{
    waitlist_id: string;
    class_id: string;
    person_id: string;
    state: string;
  }>(
    `SELECT waitlist_id, class_id, person_id, state
     FROM becomuna_auth.join_waitlist($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      input.sessionId,
      input.digest,
      input.personId,
      input.classId,
      input.waitlistId,
      input.creditMode,
      input.offerId,
      input.repeatId,
    ],
  );
}

export function claimSeat(
  sql: Sql,
  input: Command & {
    reservationId: string;
    personId: string;
    enrollmentId: string;
    classEnrollmentId: string;
    creditMode: string;
    offerId: string | null;
    repeatId: string | null;
  },
) {
  return sql.query<{
    class_enrollment_id: string;
    enrollment_id: string;
    reservation_state: string;
    credit_mode: string;
  }>(
    `SELECT class_enrollment_id, enrollment_id, reservation_state, credit_mode
     FROM becomuna_auth.claim_reserved_seat($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      input.sessionId,
      input.digest,
      input.reservationId,
      input.personId,
      input.enrollmentId,
      input.classEnrollmentId,
      input.creditMode,
      input.offerId,
      input.repeatId,
    ],
  );
}

export function releaseSeat(
  sql: Sql,
  input: Command & { reservationId: string; promotedId: string },
) {
  return sql.query<{
    reservation_id: string;
    state: string;
    promoted_reservation_id: string | null;
  }>(
    `SELECT reservation_id, state, promoted_reservation_id
     FROM becomuna_auth.release_seat($1,$2,$3,$4)`,
    [input.sessionId, input.digest, input.reservationId, input.promotedId],
  );
}

export function withdrawEnrollment(
  sql: Sql,
  input: Command & { classEnrollmentId: string; promotedId: string },
) {
  return sql.query<{
    class_enrollment_id: string;
    state: string;
    promoted_reservation_id: string | null;
  }>(
    `SELECT class_enrollment_id, state, promoted_reservation_id
     FROM becomuna_auth.withdraw_class_enrollment($1,$2,$3,$4)`,
    [input.sessionId, input.digest, input.classEnrollmentId, input.promotedId],
  );
}

export function transferClass(
  sql: Sql,
  input: Command & { priorId: string; targetClassId: string; nextId: string },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.transfer_class($1,$2,$3,$4,$5) AS id`,
    [
      input.sessionId,
      input.digest,
      input.priorId,
      input.targetClassId,
      input.nextId,
    ],
  );
}

export function authorizeRepeat(
  sql: Sql,
  input: Command & { priorId: string; authorizationId: string },
) {
  return sql.query<{
    authorization_id: string;
    person_id: string;
    prior_enrollment_id: string | null;
    consumed_by_enrollment_id: string | null;
  }>(
    `SELECT authorization_id, person_id, prior_enrollment_id, consumed_by_enrollment_id
     FROM becomuna_auth.authorize_repeat($1,$2,$3,$4)`,
    [input.sessionId, input.digest, input.priorId, input.authorizationId],
  );
}

export function openCohort(
  sql: Sql,
  input: Command & {
    deploymentId: string;
    cohortId: string;
    code: string;
    title: string;
    capacity: number | null;
  },
) {
  return sql.query<{ cohort_id: string; deployment_id: string; state: string }>(
    `SELECT cohort_id, deployment_id, state
     FROM becomuna_auth.open_cohort($1,$2,$3,$4,$5,$6,$7)`,
    [
      input.sessionId,
      input.digest,
      input.deploymentId,
      input.cohortId,
      input.code,
      input.title,
      input.capacity,
    ],
  );
}

export function joinCohort(
  sql: Sql,
  input: Command & { cohortId: string; enrollmentId: string; memberId: string },
) {
  return sql.query<{
    member_id: string;
    cohort_id: string;
    enrollment_id: string;
    class_enrollment_created: boolean;
  }>(
    `SELECT member_id, cohort_id, enrollment_id, class_enrollment_created
     FROM becomuna_auth.join_cohort($1,$2,$3,$4,$5)`,
    [
      input.sessionId,
      input.digest,
      input.cohortId,
      input.enrollmentId,
      input.memberId,
    ],
  );
}

export function associateCohortClass(
  sql: Sql,
  input: Command & { cohortId: string; classId: string; linkId: string },
) {
  return sql.query<{ link_id: string; cohort_id: string; class_id: string }>(
    `SELECT link_id, cohort_id, class_id
     FROM becomuna_auth.associate_cohort_class($1,$2,$3,$4,$5)`,
    [
      input.sessionId,
      input.digest,
      input.cohortId,
      input.classId,
      input.linkId,
    ],
  );
}

export function registerContentAsset(
  sql: Sql,
  input: Command & {
    operationId: string;
    assetId: string;
    storageKey: string;
    mimeType: string;
    contentDigest: string;
  },
) {
  return sql.query<{ asset_id: string; storage_key: string; digest: string }>(
    `SELECT asset_id, storage_key, digest
     FROM becomuna_auth.register_content_asset($1,$2,$3,$4,$5,$6,$7)`,
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.assetId,
      input.storageKey,
      input.mimeType,
      input.contentDigest,
    ],
  );
}

export function grantContentRights(
  sql: Sql,
  input: Command & { operationId: string; assetId: string; grantId: string },
) {
  return sql.query<{ grant_id: string; asset_id: string; purpose: string }>(
    `SELECT grant_id, asset_id, purpose
     FROM becomuna_auth.grant_content_rights($1,$2,$3,$4,$5)`,
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.assetId,
      input.grantId,
    ],
  );
}

export function authorCurriculum(
  sql: Sql,
  input: Command & {
    operationId: string;
    courseId: string;
    courseVersionId: string;
    title: string;
    code: string;
    revision: number;
    structure: unknown;
  },
) {
  return sql.query<{
    course_version_id: string;
    state: string;
    unit_count: number;
  }>(
    `SELECT course_version_id, state, unit_count
     FROM becomuna_auth.author_curriculum($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.courseId,
      input.courseVersionId,
      input.title,
      input.code,
      input.revision,
      JSON.stringify(input.structure),
    ],
  );
}

export function reviewCurriculum(
  sql: Sql,
  input: Command & {
    operationId: string;
    courseVersionId: string;
    reviewId: string;
    decision: string;
    claimKey: string;
  },
) {
  return sql.query<{
    review_id: string;
    course_version_id: string;
    decision: string;
  }>(
    `SELECT review_id, course_version_id, decision
     FROM becomuna_auth.review_curriculum($1,$2,$3,$4,$5,$6,$7)`,
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.courseVersionId,
      input.reviewId,
      input.decision,
      input.claimKey,
    ],
  );
}

export function publishCurriculum(
  sql: Sql,
  input: Command & {
    operationId: string;
    courseVersionId: string;
    manifestId: string;
  },
) {
  return sql.query<{
    course_version_id: string;
    state: string;
    manifest_id: string | null;
    review_decision: string | null;
  }>(
    `SELECT course_version_id, state, manifest_id, review_decision
     FROM becomuna_auth.publish_curriculum($1,$2,$3,$4,$5)`,
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.courseVersionId,
      input.manifestId,
    ],
  );
}

/** Publish the assessments an imported course plans, once each. */
export function publishCurriculumAssessments(
  sql: Sql,
  input: Command & { operationId: string; courseVersionId: string },
) {
  return sql.query<{ published: number }>(
    'SELECT becomuna_auth.publish_curriculum_assessments($1,$2,$3,$4) AS published',
    [input.sessionId, input.digest, input.operationId, input.courseVersionId],
  );
}

export function adoptCurriculum(
  sql: Sql,
  input: Command & {
    classId: string;
    courseVersionId: string;
    adoptionId: string;
    classAdoptionId: string;
  },
) {
  return sql.query<{
    adoption_id: string;
    class_adoption_id: string;
    course_version_id: string;
    class_id: string;
  }>(
    `SELECT adoption_id, class_adoption_id, course_version_id, class_id
     FROM becomuna_auth.adopt_curriculum($1,$2,$3,$4,$5,$6)`,
    [
      input.sessionId,
      input.digest,
      input.classId,
      input.courseVersionId,
      input.adoptionId,
      input.classAdoptionId,
    ],
  );
}

export function withdrawCurriculum(
  sql: Sql,
  input: Command & {
    courseVersionId: string;
    withdrawalId: string;
    reason: string;
  },
) {
  return sql.query<{
    withdrawal_id: string;
    course_version_id: string;
    pinned_adoptions: number;
  }>(
    `SELECT withdrawal_id, course_version_id, pinned_adoptions
     FROM becomuna_auth.withdraw_curriculum($1,$2,$3,$4,$5)`,
    [
      input.sessionId,
      input.digest,
      input.courseVersionId,
      input.withdrawalId,
      input.reason,
    ],
  );
}

export function publishTrack(
  sql: Sql,
  input: Command & {
    classId: string;
    trackId: string;
    trackVersionId: string;
    policyId: string;
    trackAdoptionId: string;
    title: string;
    learnerChoiceEnabled: boolean;
    switchingEnabled: boolean;
  },
) {
  return sql.query<{
    track_id: string;
    track_version_id: string;
    track_adoption_id: string;
    policy_id: string;
    title: string;
    learner_choice_enabled: boolean;
  }>(
    `SELECT track_id, track_version_id, track_adoption_id, policy_id, title, learner_choice_enabled
     FROM becomuna_auth.publish_instructional_track($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      input.sessionId,
      input.digest,
      input.classId,
      input.trackId,
      input.trackVersionId,
      input.policyId,
      input.trackAdoptionId,
      input.title,
      input.learnerChoiceEnabled,
      input.switchingEnabled,
    ],
  );
}

export function listTracks(sql: Sql, classId: string) {
  return sql.query<{
    track_adoption_id: string;
    track_version_id: string;
    title: string;
    learner_choice_enabled: boolean;
    switching_enabled: boolean;
  }>(
    `SELECT track_adoption_id, track_version_id, title, learner_choice_enabled, switching_enabled
    FROM becomuna_auth.list_class_instructional_tracks($1)`,
    [classId],
  );
}

export function chooseTrack(
  sql: Sql,
  input: Command & {
    classEnrollmentId: string;
    trackAdoptionId: string;
    selectionId: string;
  },
) {
  return sql.query<{
    selection_id: string;
    class_enrollment_id: string;
    policy_id: string;
    learner_choice: boolean;
  }>(
    `SELECT selection_id, class_enrollment_id, policy_id, learner_choice
     FROM becomuna_auth.select_instructional_track($1,$2,$3,$4,$5)`,
    [
      input.sessionId,
      input.digest,
      input.classEnrollmentId,
      input.trackAdoptionId,
      input.selectionId,
    ],
  );
}

export function publishSupplement(
  sql: Sql,
  input: Command & {
    classId: string;
    courseVersionId: string;
    supplementId: string;
    revisionId: string;
    title: string;
  },
) {
  return sql.query<{
    supplement_id: string;
    revision_id: string;
    state: string;
    course_version_id: string;
  }>(
    `SELECT supplement_id, revision_id, state, course_version_id
     FROM becomuna_auth.publish_supplement($1,$2,$3,$4,$5,$6,$7)`,
    [
      input.sessionId,
      input.digest,
      input.classId,
      input.courseVersionId,
      input.supplementId,
      input.revisionId,
      input.title,
    ],
  );
}

export function startCourseAttempt(
  sql: Sql,
  input: Command & { classEnrollmentId: string; attemptId: string },
) {
  return sql.query<{
    attempt_id: string;
    class_enrollment_id: string;
    attempt_no: number;
    state: string;
  }>(
    `SELECT attempt_id, class_enrollment_id, attempt_no, state
     FROM becomuna_auth.start_course_attempt($1,$2,$3,$4)`,
    [input.sessionId, input.digest, input.classEnrollmentId, input.attemptId],
  );
}

export interface ClassEnrollmentLifecycleRow {
  event_id: string;
  revision: number;
  event_kind: string;
  state: string;
  credit_mode: string | null;
  starts_at: Date;
  ends_at: Date | null;
  recorded_at: Date;
  actor_context_id: string | null;
  previous_class_enrollment_id: string | null;
  consent_id: string | null;
}

export interface ProgramEnrollmentLifecycleRow {
  event_id: string;
  revision: number;
  event_kind: string;
  state: string;
  starts_at: Date;
  ends_at: Date | null;
  recorded_at: Date;
  actor_context_id: string | null;
  previous_enrollment_id: string | null;
  admission_offer_id: string | null;
}

export function classEnrollmentLifecycle(
  sql: Sql,
  classEnrollmentId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<ClassEnrollmentLifecycleRow>(
    `SELECT event_id, revision, event_kind, state, credit_mode,
            starts_at, ends_at, recorded_at, actor_context_id,
            previous_class_enrollment_id, consent_id
     FROM becomuna_auth.class_enrollment_lifecycle_readback($1,$2,$3)`,
    [classEnrollmentId, limit, after],
  );
}

export function programEnrollmentLifecycle(
  sql: Sql,
  enrollmentId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<ProgramEnrollmentLifecycleRow>(
    `SELECT event_id, revision, event_kind, state,
            starts_at, ends_at, recorded_at, actor_context_id,
            previous_enrollment_id, admission_offer_id
     FROM becomuna_auth.program_enrollment_lifecycle_readback($1,$2,$3)`,
    [enrollmentId, limit, after],
  );
}

export interface LearningRequirementRow extends QueryResultRow {
  requirement_id: string;
  offering_version_id: string;
  course_version_id: string | null;
  competency_version_id: string | null;
  required_course_version_id: string | null;
  refresh_after_days: number | null;
  rule: unknown;
  created_at: Date;
}

export interface LearnerRequirementAssignmentRow extends QueryResultRow {
  assignment_id: string;
  enrollment_id: string;
  requirement_id: string;
  assigned_by: string | null;
  due_at: Date | null;
  state: string;
  outcome_id: string | null;
  created_at: Date;
}

export function learningRequirements(
  sql: Sql,
  offeringVersionId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<LearningRequirementRow>(
    `SELECT requirement_id, offering_version_id, course_version_id,
            competency_version_id, required_course_version_id,
            refresh_after_days, rule, created_at
     FROM becomuna_auth.learning_requirements_readback($1,$2,$3)`,
    [offeringVersionId, limit, after],
  );
}

export function arrangeLearningRequirement(
  sql: Sql,
  command: Command,
  operationId: string,
  requirementId: string,
  at: { sectionId?: string | null; position: number; after: string[] },
) {
  return sql.query(
    'SELECT becomuna_auth.arrange_learning_requirement($1,$2,$3,$4,$5,$6,$7)',
    [
      command.sessionId,
      command.digest,
      operationId,
      requirementId,
      at.sectionId ?? null,
      at.position,
      at.after,
    ],
  );
}

export function defineLearningRequirement(
  sql: Sql,
  input: Command & {
    operationId: string;
    requirementId: string;
    offeringVersionId: string;
    courseVersionId: string | null;
    competencyVersionId: string | null;
    requiredCourseVersionId: string | null;
    refreshAfterDays: number | null;
    rule: unknown;
  },
) {
  return sql.query<{ requirement_id: string; offering_version_id: string }>(
    `SELECT requirement_id, offering_version_id
     FROM becomuna_auth.define_learning_requirement($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.requirementId,
      input.offeringVersionId,
      input.courseVersionId,
      input.competencyVersionId,
      input.requiredCourseVersionId,
      input.refreshAfterDays,
      JSON.stringify(input.rule),
    ],
  );
}

export function learnerRequirementAssignments(
  sql: Sql,
  enrollmentId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<LearnerRequirementAssignmentRow>(
    `SELECT assignment_id, enrollment_id, requirement_id, assigned_by,
            due_at, state, outcome_id, created_at
     FROM becomuna_auth.learner_requirement_assignments_readback($1,$2,$3)`,
    [enrollmentId, limit, after],
  );
}

export function assignLearnerRequirement(
  sql: Sql,
  input: Command & {
    assignmentId: string;
    enrollmentId: string;
    requirementId: string;
    dueAt: string | null;
  },
) {
  return sql.query<{
    assignment_id: string;
    enrollment_id: string;
    requirement_id: string;
    state: string;
  }>(
    `SELECT assignment_id, enrollment_id, requirement_id, state
     FROM becomuna_auth.assign_learner_requirement($1,$2,$3,$4,$5,$6)`,
    [
      input.sessionId,
      input.digest,
      input.assignmentId,
      input.enrollmentId,
      input.requirementId,
      input.dueAt,
    ],
  );
}

export function transitionLearnerRequirementAssignment(
  sql: Sql,
  input: Command & {
    assignmentId: string;
    expectedState: string;
    nextState: string;
    outcomeId: string | null;
  },
) {
  return sql.query<{ assignment_id: string; state: string }>(
    `SELECT assignment_id, state
     FROM becomuna_auth.transition_learner_requirement_assignment($1,$2,$3,$4,$5,$6)`,
    [
      input.sessionId,
      input.digest,
      input.assignmentId,
      input.expectedState,
      input.nextState,
      input.outcomeId,
    ],
  );
}

export function provisionEnrollmentLearningRequirements(
  sql: Sql,
  input: Command & { enrollmentId: string },
) {
  return sql.query<{
    assignment_id: string;
    requirement_id: string;
    state: string;
  }>(
    `SELECT assignment_id, requirement_id, state
     FROM becomuna_auth.provision_enrollment_learning_requirements($1,$2,$3)`,
    [input.sessionId, input.digest, input.enrollmentId],
  );
}

export function reconcileLearnerRequirementsForOutcome(
  sql: Sql,
  input: Command & { outcomeId: string },
) {
  return sql.query<{
    assignment_id: string;
    requirement_id: string;
    state: string;
  }>(
    `SELECT assignment_id, requirement_id, state
     FROM becomuna_auth.reconcile_learner_requirements_for_outcome($1,$2,$3)`,
    [input.sessionId, input.digest, input.outcomeId],
  );
}

export function cancelAdmissionApplicationInformationRequest(
  sql: Sql,
  input: Command & { requestId: string },
) {
  return sql.query<{
    application_id: string;
    request_id: string;
    application_state: string;
  }>(
    `SELECT application_id, request_id, application_state
     FROM becomuna_auth.cancel_admission_application_information_request($1,$2,$3)`,
    [input.sessionId, input.digest, input.requestId],
  );
}

/** Curriculum Studio plan import (migration 0180). */
export function readCurriculumPlan(
  sql: Sql,
  input: Command & { operationId: string; importId: string },
) {
  return sql.query<{ receipt: unknown }>(
    'SELECT becomuna_auth.read_curriculum_plan($1,$2,$3,$4) AS receipt',
    [input.sessionId, input.digest, input.operationId, input.importId],
  );
}

export function scaffoldCurriculumPlan(
  sql: Sql,
  input: Command & {
    operationId: string;
    importId: string;
    sourceAssetId: string;
    sourceDigest: string;
    rightsGrantId: string;
    plan: unknown;
    compiled: unknown;
  },
) {
  return sql.query<{ receipt: unknown }>(
    'SELECT becomuna_auth.scaffold_curriculum_plan($1,$2,$3,$4,$5,$6,$7,$8,$9) AS receipt',
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.importId,
      input.sourceAssetId,
      input.sourceDigest,
      input.rightsGrantId,
      JSON.stringify(input.plan),
      JSON.stringify(input.compiled),
    ],
  );
}

/** Link the files of the revision before into a new one that still plans them (migration 0284). */
export function carryCurriculumPlanContent(
  sql: Sql,
  input: Command & {
    operationId: string;
    importId: string;
    replacedAssetKeys: readonly string[];
  },
) {
  return sql.query<{ carried: number }>(
    'SELECT becomuna_auth.carry_curriculum_plan_content($1,$2,$3,$4,$5) AS carried',
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.importId,
      input.replacedAssetKeys,
    ],
  );
}

/** Write the plan's instructions, links and guides into its new drafts. */
export async function writeScaffoldLessonContent(
  sql: Sql,
  command: Command,
  courses: readonly {
    courseVersionId: string;
    units: readonly {
      lessons: readonly {
        id: string;
        teacherGuide: string | undefined;
        facilitatorGuide: string | undefined;
        activities: readonly {
          id: string;
          instructions: string | undefined;
          link: string | undefined;
        }[];
      }[];
    }[];
  }[],
) {
  for (const course of courses) {
    const lessons = course.units.flatMap((unit) => unit.lessons);
    const written = lessons
      .map((lesson) => ({
        ...lesson,
        activities: lesson.activities.filter(
          (item) => item.instructions ?? item.link,
        ),
      }))
      .filter((lesson) => lesson.teacherGuide ?? lesson.activities.length);
    const { rows } = written.length
      ? await sql.query<{ lesson_id: string; revision: string }>(
          'SELECT DISTINCT lesson_id, revision FROM becomuna_auth.course_lesson_content_with_revision($1)',
          [course.courseVersionId],
        )
      : { rows: [] };
    const revisions = new Map(rows.map((row) => [row.lesson_id, row.revision]));
    for (const lesson of written) {
      const linked = lesson.activities.some((item) => item.link);
      if (linked) {
        await sql.query(
          'SELECT becomuna_auth.write_lesson_details($1,$2,$3,$4,$5,$6,$7,$8)',
          [
            command.sessionId,
            command.digest,
            lesson.id,
            lesson.teacherGuide ?? '',
            lesson.activities.map((item) => item.id),
            lesson.activities.map((item) => item.instructions ?? ''),
            lesson.activities.map((item) => item.link ?? ''),
            revisions.get(lesson.id),
          ],
        );
        continue;
      }
      await sql.query(
        'SELECT becomuna_auth.write_lesson_content_checked($1,$2,$3,$4,$5,$6,$7)',
        [
          command.sessionId,
          command.digest,
          lesson.id,
          lesson.teacherGuide ?? '',
          lesson.activities.map((item) => item.id),
          lesson.activities.map((item) => item.instructions),
          revisions.get(lesson.id),
        ],
      );
    }
    for (const { id, facilitatorGuide } of lessons) {
      if (facilitatorGuide === undefined) continue;
      await writeLessonFacilitatorGuide(sql, {
        ...command,
        lessonId: id,
        guide: facilitatorGuide,
      });
    }
  }
}

export function fulfillCurriculumContent(
  sql: Sql,
  input: Command & {
    operationId: string;
    planImportId: string;
    batchImportId: string;
    sourceAssetId: string;
    sourceDigest: string;
    rightsGrantId: string;
    batch: unknown;
  },
) {
  return sql.query<{ receipt: unknown }>(
    'SELECT becomuna_auth.fulfill_curriculum_content($1,$2,$3,$4,$5,$6,$7,$8,$9) AS receipt',
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.planImportId,
      input.batchImportId,
      input.sourceAssetId,
      input.sourceDigest,
      input.rightsGrantId,
      JSON.stringify(input.batch),
    ],
  );
}

export interface CurriculumPlanImportRow extends QueryResultRow {
  import_id: string;
  package_key: string;
  title: string;
  revision: number;
  course_count: number;
  asset_count: number;
  loaded_count: number;
  created_at: Date | string;
}

/** The plans an operation's organization imported, newest first. */
export function listCurriculumPlanImports(
  sql: Sql,
  input: Command & { operationId: string },
) {
  return sql.query<CurriculumPlanImportRow>(
    'SELECT * FROM becomuna_auth.list_curriculum_plan_imports($1,$2,$3)',
    [input.sessionId, input.digest, input.operationId],
  );
}

export interface CurriculumPlanReleaseRow extends QueryResultRow {
  course_version_id: string;
  content_digest: string;
  ready: boolean;
  blockers: unknown;
  review_decision: string | null;
  review_current: boolean;
  reviewed_at: Date | string | null;
}

/** What stands between each imported course and release (migration 0182). */
export function readCurriculumPlanRelease(
  sql: Sql,
  input: Command & { operationId: string; importId: string },
) {
  return sql.query<CurriculumPlanReleaseRow>(
    'SELECT * FROM becomuna_auth.read_curriculum_plan_release($1,$2,$3,$4)',
    [input.sessionId, input.digest, input.operationId, input.importId],
  );
}

export function discardCurriculumPlanImport(
  sql: Sql,
  input: Command & { operationId: string; importId: string },
) {
  return sql.query<{ import_id: string; replayed: boolean }>(
    'SELECT import_id, replayed FROM becomuna_auth.discard_curriculum_plan_import($1,$2,$3,$4)',
    [input.sessionId, input.digest, input.operationId, input.importId],
  );
}

export function reviewCurriculumPlanCourse(
  sql: Sql,
  input: Command & {
    operationId: string;
    importId: string;
    courseVersionId: string;
    reviewId: string;
    decision: string;
    contentDigest: string;
  },
) {
  return sql.query<{
    review_id: string;
    course_version_id: string;
    decision: string;
  }>(
    'SELECT * FROM becomuna_auth.review_curriculum_plan_course($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      input.sessionId,
      input.digest,
      input.operationId,
      input.importId,
      input.courseVersionId,
      input.reviewId,
      input.decision,
      input.contentDigest,
    ],
  );
}

export interface OrganizationCurriculumRow extends QueryResultRow {
  course_id: string;
  title: string;
  code: string | null;
  latest_version_id: string;
  latest_revision: number;
  latest_state: string;
  published_version_id: string | null;
  published_revision: number | null;
  version_count: number;
  unit_count: number;
  updated_at: Date | string;
}

/** The courses an organization publishes (migration 0157). */
export function listOrganizationCurriculum(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    search: string | null,
    limit: number,
    after: string | null,
  ],
) {
  return sql.query<OrganizationCurriculumRow>(
    `SELECT course_id, title, code, latest_version_id, latest_revision, latest_state,
       published_version_id, published_revision, version_count, unit_count, updated_at
     FROM becomuna_auth.list_organization_curriculum($1,$2,$3,$4,$5,$6)`,
    values,
  );
}

export interface OrganizationCurriculumDetail {
  courseId: string;
  title: string;
  code: string | null;
  publisherId: string;
  publisherName: string;
  versions: Array<{
    courseVersionId: string;
    revision: number;
    title: string;
    state: string;
    createdAt: string;
    publishedAt: string | null;
    reviewDecision: string | null;
  }>;
  units: Array<{
    unitId: string;
    title: string;
    position: number;
    lessonCount: number;
    activityCount: number;
  }>;
  adoptions: Array<{
    classId: string;
    className: string;
    courseVersionId: string;
    revision: number;
  }>;
}

/** One course an organization publishes, or null (migration 0157). */
export function getOrganizationCurriculum(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    courseId: string,
  ],
) {
  return sql.query<{ curriculum: OrganizationCurriculumDetail | null }>(
    'SELECT becomuna_auth.get_organization_curriculum($1,$2,$3,$4) AS curriculum',
    values,
  );
}

// Program configuration (0160): options, the blueprint catalog, one
// program's configuration and the configuration commands. The database
// returns the API shape as JSON.

export function programConfigurationOptions(sql: Sql) {
  return sql.query<{ options: Record<string, unknown> }>(
    'SELECT becomuna_auth.program_configuration_options() AS options',
  );
}

export interface ProgramBlueprintRow extends QueryResultRow {
  blueprint_id: string;
  blueprint_version_id: string;
  code: string;
  title: string;
  summary: string;
  revision: number;
  owner_id: string | null;
  settings: { fields?: Record<string, { kind: string; value?: unknown }> };
}

export function listProgramBlueprints(
  sql: Sql,
  values: readonly [sessionId: string, digest: string, organizationId: string],
) {
  return sql.query<ProgramBlueprintRow>(
    `SELECT blueprint_id, blueprint_version_id, code, title, summary, revision, owner_id, settings
     FROM becomuna_auth.list_program_blueprints($1,$2,$3)`,
    values,
  );
}

export function getProgramConfiguration(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    programId: string,
  ],
) {
  return sql.query<{ configuration: Record<string, unknown> | null }>(
    'SELECT becomuna_auth.get_program_configuration($1,$2,$3,$4) AS configuration',
    values,
  );
}

export function createConfiguredProgram(
  sql: Sql,
  input: Command & {
    organizationId: string;
    programId: string;
    programVersionId: string;
    blueprintVersionId: string | null;
    title: string;
    description: string;
    audience: unknown;
    commandId: string;
  },
) {
  return sql.query<{ configuration: Record<string, unknown> }>(
    `SELECT becomuna_auth.create_configured_program($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10) AS configuration`,
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.programId,
      input.programVersionId,
      input.blueprintVersionId,
      input.title,
      input.description,
      JSON.stringify(input.audience),
      input.commandId,
    ],
  );
}

export function setProgramAudience(
  sql: Sql,
  input: Command & {
    organizationId: string;
    programVersionId: string;
    expectedRevision: number;
    audience: unknown;
    commandId: string;
  },
) {
  return sql.query<{ settings: Record<string, unknown> }>(
    `SELECT becomuna_auth.set_program_audience($1,$2,$3,$4,$5,$6::jsonb,$7) AS settings`,
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.programVersionId,
      input.expectedRevision,
      JSON.stringify(input.audience),
      input.commandId,
    ],
  );
}

export function setProgramOutcomes(
  sql: Sql,
  input: Command & {
    organizationId: string;
    programVersionId: string;
    expectedRevision: number;
    isCredit: boolean;
    isCertificate: boolean;
    credentials: unknown;
    commandId: string;
  },
) {
  return sql.query<{ settings: Record<string, unknown> }>(
    `SELECT becomuna_auth.set_program_outcomes($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9) AS settings`,
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.programVersionId,
      input.expectedRevision,
      input.isCredit,
      input.isCertificate,
      JSON.stringify(input.credentials),
      input.commandId,
    ],
  );
}

// Program Studio rules (0165).
export function setProgramRules(
  sql: Sql,
  input: Command & {
    organizationId: string;
    programVersionId: string;
    expectedRevision: number;
    rules: unknown;
    commandId: string;
  },
) {
  return sql.query<{ settings: Record<string, unknown> }>(
    `SELECT becomuna_auth.set_program_rules($1,$2,$3,$4,$5,$6::jsonb,$7) AS settings`,
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.programVersionId,
      input.expectedRevision,
      JSON.stringify(input.rules),
      input.commandId,
    ],
  );
}

// Program Studio admission and pricing (0167): each step's command takes
// its answers as one JSON object.
const settingsStepCommands = {
  set_program_admission:
    'SELECT becomuna_auth.set_program_admission($1,$2,$3,$4,$5,$6::jsonb,$7) AS settings',
  set_program_pricing:
    'SELECT becomuna_auth.set_program_pricing($1,$2,$3,$4,$5,$6::jsonb,$7) AS settings',
  set_program_page:
    'SELECT becomuna_auth.set_program_page($1,$2,$3,$4,$5,$6::jsonb,$7) AS settings',
} as const;

export function setProgramSettingsStep(
  sql: Sql,
  command: keyof typeof settingsStepCommands,
  input: Command & {
    organizationId: string;
    programVersionId: string;
    expectedRevision: number;
    answers: unknown;
    commandId: string;
  },
) {
  return sql.query<{ settings: Record<string, unknown> }>(
    settingsStepCommands[command],
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.programVersionId,
      input.expectedRevision,
      JSON.stringify(input.answers),
      input.commandId,
    ],
  );
}

// Program Studio calendar (0166): the organization's sites and academic
// years, and the calendar command.
export function programCalendarChoices(
  sql: Sql,
  values: readonly [sessionId: string, digest: string, organizationId: string],
) {
  return sql.query<{ choices: Record<string, unknown> }>(
    'SELECT becomuna_auth.program_calendar_choices($1,$2,$3) AS choices',
    values,
  );
}

export function setProgramCalendar(
  sql: Sql,
  input: Command & {
    organizationId: string;
    programVersionId: string;
    expectedRevision: number;
    calendar: unknown;
    commandId: string;
  },
) {
  return sql.query<{ settings: Record<string, unknown> }>(
    `SELECT becomuna_auth.set_program_calendar($1,$2,$3,$4,$5,$6::jsonb,$7) AS settings`,
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.programVersionId,
      input.expectedRevision,
      JSON.stringify(input.calendar),
      input.commandId,
    ],
  );
}

// Program configuration cleanup (0162): credential issuers and age
// exceptions.

export function listProgramIssuers(
  sql: Sql,
  values: readonly [sessionId: string, digest: string, organizationId: string],
) {
  return sql.query<{ organization_id: string; name: string; related: boolean }>(
    `SELECT organization_id, name, related
     FROM becomuna_auth.list_program_issuers($1,$2,$3)
     ORDER BY related, name, organization_id`,
    values,
  );
}

export function listProgramAgeExceptions(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    classId: string | null,
    state: string | null,
  ],
) {
  return sql.query<{ exception: Record<string, unknown> }>(
    'SELECT becomuna_auth.list_program_age_exceptions($1,$2,$3,$4,$5) AS exception',
    values,
  );
}

export function requestProgramAgeException(
  sql: Sql,
  input: Command & {
    organizationId: string;
    exceptionId: string;
    classId: string;
    personId: string;
    reason: string;
    commandId: string;
  },
) {
  return sql.query<{ exception: Record<string, unknown> }>(
    'SELECT becomuna_auth.request_program_age_exception($1,$2,$3,$4,$5,$6,$7,$8) AS exception',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.exceptionId,
      input.classId,
      input.personId,
      input.reason,
      input.commandId,
    ],
  );
}

export function decideProgramAgeException(
  sql: Sql,
  input: Command & {
    organizationId: string;
    exceptionId: string;
    expectedRevision: number;
    decision: string;
    note: string | null;
    commandId: string;
  },
) {
  return sql.query<{ exception: Record<string, unknown> }>(
    'SELECT becomuna_auth.decide_program_age_exception($1,$2,$3,$4,$5,$6,$7,$8) AS exception',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.exceptionId,
      input.expectedRevision,
      input.decision,
      input.note,
      input.commandId,
    ],
  );
}

export interface OrganizationProgramDetail {
  programId: string;
  title: string;
  status: string;
  latestVersion: {
    programVersionId: string;
    revision: number;
    state: string;
    description: string;
    publishedAt: string | null;
  } | null;
  offerings: Array<{
    offeringId: string;
    title: string;
    status: string;
    offeringVersionId: string | null;
    revision: number | null;
    versionState: string | null;
  }>;
  classes: Array<{
    classId: string;
    title: string;
    state: string;
    deliveryMode: string;
    capacity: number | null;
    startsAt: string | null;
    endsAt: string | null;
    siteNames: string[];
    enrolled: number;
    completed: number;
  }>;
  learners: Array<{
    personId: string;
    name: string;
    classId: string;
    className: string;
    state: string;
  }> | null;
  measures: {
    seats: { enrolled: number; capacity: number } | null;
    weeklyEnrollments: Array<{ weekStart: string; count: number }>;
    completion: { completed: number; ended: number } | null;
    attendance: { attended: number; recorded: number } | null;
  };
}

/** One program an organization publishes, with Classes and measures, or null (migration 0161). */
export function getOrganizationProgram(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    programId: string,
  ],
) {
  return sql.query<{ program: OrganizationProgramDetail | null }>(
    'SELECT becomuna_auth.get_organization_program($1,$2,$3,$4) AS program',
    values,
  );
}

export interface OrganizationCurriculumMeasures {
  courseId: string;
  classCount: number;
  learners: number;
  completion: { completed: number; ended: number } | null;
  adoptionsByVersion: Array<{
    courseVersionId: string;
    revision: number;
    classes: number;
  }>;
}

/** How one course an organization publishes is used, or null (migration 0161). */
export function getOrganizationCurriculumMeasures(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    courseId: string,
  ],
) {
  return sql.query<{ measures: OrganizationCurriculumMeasures | null }>(
    'SELECT becomuna_auth.get_organization_curriculum_measures($1,$2,$3,$4) AS measures',
    values,
  );
}

// Program Studio review and publication (0172): the review read and
// confirmation, publication, registration and the live page.
export function programReview(
  sql: Sql,
  values: readonly [
    sessionId: string,
    digest: string,
    organizationId: string,
    programVersionId: string,
  ],
) {
  return sql.query<{ review: Record<string, unknown> | null }>(
    'SELECT becomuna_auth.get_program_review($1,$2,$3,$4) AS review',
    values,
  );
}

export function confirmProgramReview(
  sql: Sql,
  input: Command & {
    organizationId: string;
    programVersionId: string;
    expectedRevision: number;
    jurisdictionId: string | null;
    commandId: string;
  },
) {
  return sql.query<{ settings: Record<string, unknown> }>(
    'SELECT becomuna_auth.confirm_program_review($1,$2,$3,$4,$5,$6,$7) AS settings',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.programVersionId,
      input.expectedRevision,
      input.jurisdictionId,
      input.commandId,
    ],
  );
}

export function publishConfiguredProgram(
  sql: Sql,
  input: Command & {
    organizationId: string;
    programVersionId: string;
    expectedRevision: number;
    commandId: string;
  },
) {
  return sql.query<{ release: Record<string, unknown> }>(
    'SELECT becomuna_auth.publish_configured_program($1,$2,$3,$4,$5,$6) AS release',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.programVersionId,
      input.expectedRevision,
      input.commandId,
    ],
  );
}

const releaseCommands = {
  set_program_registration:
    'SELECT becomuna_auth.set_program_registration($1,$2,$3,$4,$5,$6,$7) AS release',
  set_program_page_live:
    'SELECT becomuna_auth.set_program_page_live($1,$2,$3,$4,$5,$6,$7) AS release',
} as const;

export function setProgramRelease(
  sql: Sql,
  command: keyof typeof releaseCommands,
  input: Command & {
    organizationId: string;
    programVersionId: string;
    expectedRevision: number;
    value: boolean;
    commandId: string;
  },
) {
  return sql.query<{ release: Record<string, unknown> }>(
    releaseCommands[command],
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.programVersionId,
      input.expectedRevision,
      input.value,
      input.commandId,
    ],
  );
}

/** A program's live public page (0172), or nothing. No session. */
export function publicProgramPage(sql: Sql, programId: string) {
  return sql.query<{ page: Record<string, unknown> | null }>(
    'SELECT becomuna_auth.public_program_page($1) AS page',
    [programId],
  );
}

export interface MyAdmissionApplicationRow extends RegistrarAdmissionRow {
  is_self: boolean;
  open_information_requests: number;
}

/** The actor's and their dependents' applications across opportunities. */
export function myAdmissionApplications(
  sql: Sql,
  limit: number,
  after: string | null,
) {
  return sql.query<MyAdmissionApplicationRow>(
    `SELECT application_id, deployment_id, deployment_name, person_id,
            given_name, family_name, is_self, application_state, submitted_at,
            decision, decided_at, NULL::text AS decision_reason, offer_id,
            offer_state, offer_expires_at, open_information_requests
     FROM becomuna_auth.my_admission_applications($1,$2)`,
    [limit, after],
  );
}

/** One registrar queue row, under the queue's authority. */
export function registrarAdmissionApplication(
  sql: Sql,
  operationId: string,
  applicationId: string,
) {
  return sql.query<RegistrarAdmissionRow>(
    `SELECT application_id, deployment_id, deployment_name, person_id,
            given_name, family_name, application_state, submitted_at,
            decision, decided_at, decision_reason, offer_id, offer_state,
            offer_expires_at
     FROM becomuna_auth.registrar_admission_application($1,$2)`,
    [operationId, applicationId],
  );
}

export interface MyProgramEnrollmentRow extends QueryResultRow {
  enrollment_id: string;
  person_id: string;
  given_name: string;
  family_name: string;
  is_self: boolean;
  deployment_id: string;
  deployment_name: string;
  offering_title: string;
  offering_version_id: string;
  state: string;
  starts_at: Date;
  ends_at: Date | null;
  class_placements: number;
}

/** Program enrollments of the actor and their dependents. */
export function myProgramEnrollments(
  sql: Sql,
  limit: number,
  after: string | null,
) {
  return sql.query<MyProgramEnrollmentRow>(
    `SELECT enrollment_id, person_id, given_name, family_name, is_self,
            deployment_id, deployment_name, offering_title, offering_version_id,
            state, starts_at, ends_at, class_placements
     FROM becomuna_auth.my_program_enrollments($1,$2)`,
    [limit, after],
  );
}

export interface EnrollmentRequirementRow extends QueryResultRow {
  assignment_id: string;
  enrollment_id: string;
  requirement_id: string;
  rule: Record<string, unknown>;
  course_version_id: string | null;
  competency_version_id: string | null;
  required_course_version_id: string | null;
  refresh_after_days: number | null;
  due_at: Date | null;
  state: string;
  outcome_id: string | null;
  outcome_decided_at: Date | null;
  created_at: Date;
}

/** An enrollment's requirements with the rule its author wrote. */
export function enrollmentRequirements(
  sql: Sql,
  enrollmentId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<EnrollmentRequirementRow>(
    `SELECT assignment_id, enrollment_id, requirement_id, rule,
            course_version_id, competency_version_id, required_course_version_id,
            refresh_after_days, due_at, state, outcome_id, outcome_decided_at,
            created_at
     FROM becomuna_auth.my_enrollment_requirements($1,$2,$3)`,
    [enrollmentId, limit, after],
  );
}

export interface EnrollmentOutcomeOptionRow extends QueryResultRow {
  outcome_id: string;
  class_id: string;
  class_title: string;
  kind: string;
  decided_at: Date;
  meets_assignment_ids: string[];
}

/** Current outcomes that a learner or guardian may cite for a requirement. */
export function enrollmentOutcomeOptions(sql: Sql, enrollmentId: string) {
  return sql.query<EnrollmentOutcomeOptionRow>(
    `SELECT outcome_id, class_id, class_title, kind, decided_at,
            meets_assignment_ids
     FROM becomuna_auth.my_enrollment_outcome_options($1)`,
    [enrollmentId],
  );
}

export interface LearnerRecordShareRow {
  grant_id: string;
  consent_id: string;
  subject_id: string;
  grantee_id: string;
  class_id: string;
  valid_from: Date;
  valid_to: Date;
}

/** A learner or guardian shares the learner record with a class teacher. */
export function shareLearnerRecord(
  sql: Sql,
  input: Command & {
    grantId: string;
    classEnrollmentId: string;
    granteeId: string;
    validTo: string;
  },
) {
  return sql.query<LearnerRecordShareRow>(
    `SELECT grant_id, consent_id, subject_id, grantee_id, class_id, valid_from, valid_to
     FROM becomuna_auth.share_learner_record($1,$2,$3,$4,$5,$6::timestamptz)`,
    [
      input.sessionId,
      input.digest,
      input.grantId,
      input.classEnrollmentId,
      input.granteeId,
      input.validTo,
    ],
  );
}

export function revokeLearnerRecordShare(
  sql: Sql,
  input: Command & { grantId: string },
) {
  return sql.query<{ grant_id: string; revoked_at: Date }>(
    `SELECT grant_id, revoked_at
     FROM becomuna_auth.revoke_learner_record_share($1,$2,$3)`,
    [input.sessionId, input.digest, input.grantId],
  );
}

export interface LearnerRecordShareListRow {
  grant_id: string;
  class_id: string;
  class_title: string;
  grantee_id: string;
  grantee_given_name: string;
  grantee_family_name: string;
  valid_from: Date;
  valid_to: Date;
  revoked_at: Date | null;
  state: 'active' | 'expired' | 'revoked';
}

export function listLearnerRecordShares(
  sql: Sql,
  input: Command & { learnerId: string },
) {
  return sql.query<LearnerRecordShareListRow>(
    `SELECT grant_id, class_id, class_title, grantee_id, grantee_given_name,
            grantee_family_name, valid_from, valid_to, revoked_at, state
     FROM becomuna_auth.list_learner_record_shares($1,$2,$3)`,
    [input.sessionId, input.digest, input.learnerId],
  );
}

export interface LearnerRecordShareOptionRow {
  class_enrollment_id: string;
  class_id: string;
  class_title: string;
  grantee_id: string;
  grantee_given_name: string;
  grantee_family_name: string;
  latest_valid_to: Date;
}

/** The teachers the learner record could be shared with now, by class. */
export function listLearnerRecordShareOptions(
  sql: Sql,
  input: Command & { learnerId: string },
) {
  return sql.query<LearnerRecordShareOptionRow>(
    `SELECT class_enrollment_id, class_id, class_title, grantee_id,
            grantee_given_name, grantee_family_name, latest_valid_to
     FROM becomuna_auth.learner_record_share_options($1,$2,$3)`,
    [input.sessionId, input.digest, input.learnerId],
  );
}

/** The shares in force that learners of one class gave the caller. */
export function listMyClassRecordShares(
  sql: Sql,
  input: Command & { classId: string },
) {
  return sql.query<{
    grant_id: string;
    learner_id: string;
    valid_from: Date;
    valid_to: Date;
  }>(
    `SELECT grant_id, learner_id, valid_from, valid_to
     FROM becomuna_auth.my_class_record_shares($1,$2,$3)`,
    [input.sessionId, input.digest, input.classId],
  );
}
