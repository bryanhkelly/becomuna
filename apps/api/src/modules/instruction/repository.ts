import { hasDatabaseFunction } from '../../foundation/installed-function.js';
import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';

export interface ClassRow extends QueryResultRow {
  id: string;
  title: string;
  state: string;
  delivery_mode: string;
  starts_at: Date | null;
  ends_at: Date | null;
}

export interface AccessRow extends QueryResultRow {
  class_id: string;
  title: string;
  state: string;
  delivery_mode: string;
  as_teacher: boolean;
  as_learner: boolean;
}

export interface RosterRow extends QueryResultRow {
  id: string;
  person_id: string;
  given_name: string;
  family_name: string;
  state: string;
  credit_mode: string;
}

export interface ScheduleRow extends QueryResultRow {
  id: string;
  state: string;
  delivery_mode: string;
  event_title: string | null;
  scheduled_start: Date | null;
  scheduled_end: Date | null;
  actual_start: Date | null;
  actual_end: Date | null;
  time_zone: string | null;
  place: 'in_person' | 'online' | null;
}

/** The time zone of classes, sessions or duties the caller takes part in. */
export async function timeZones(
  sql: Sql,
  kind: 'class' | 'session' | 'duty',
  ids: readonly string[],
) {
  if (!ids.length) return new Map<string, string>();
  const { rows } = await sql.query<{ id: string; time_zone: string }>(
    'SELECT id, time_zone FROM becomuna_auth.my_schedule_time_zones($1,$2::uuid[])',
    [kind, ids],
  );
  return new Map(rows.map((row) => [row.id, row.time_zone]));
}

export function teachingClasses(sql: Sql, limit: number, after: string | null) {
  return sql.query<ClassRow & { operation_id: string }>(
    `SELECT class_id AS id, title, state, delivery_mode, starts_at, ends_at, operation_id
     FROM becomuna_auth.my_teaching_classes($1, $2)`,
    [limit, after],
  );
}

export function learningClasses(sql: Sql, limit: number, after: string | null) {
  return sql.query<ClassRow & { enrollment_id: string }>(
    `SELECT class_enrollment_id AS enrollment_id, class_id AS id, title,
            enrollment_state AS state, delivery_mode, starts_at, ends_at
     FROM becomuna_auth.my_classes($1, $2)`,
    [limit, after],
  );
}

export function classAccess(sql: Sql, classId: string) {
  return sql.query<AccessRow>(
    `SELECT class_id, title, state, delivery_mode, as_teacher, as_learner
     FROM becomuna_auth.class_access($1)`,
    [classId],
  );
}

export function roster(
  sql: Sql,
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<RosterRow>(
    `SELECT class_enrollment_id AS id, person_id, given_name, family_name, state, credit_mode
     FROM becomuna_auth.class_roster($1, $2, $3)`,
    [classId, limit, after],
  );
}

export function schedule(
  sql: Sql,
  classId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<ScheduleRow>(
    `SELECT s.session_id AS id, s.state, s.delivery_mode, s.event_title, s.scheduled_start, s.scheduled_end,
            s.actual_start, s.actual_end, s.time_zone, p.place
     FROM becomuna_auth.class_session_schedule($1, $2, $3) s
     LEFT JOIN becomuna_auth.class_session_places($1) p ON p.session_id = s.session_id
     ORDER BY s.session_id`,
    [classId, limit, after],
  );
}

/** Onsite evidence, not an official daily-attendance or custody decision. */
export function recordPresence(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    blockId: string;
    enrollmentId: string;
    presenceId: string;
    depart: boolean;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.record_room_presence($1,$2,$3,$4,$5,$6) AS id`,
    [
      input.sessionId,
      input.digest,
      input.blockId,
      input.enrollmentId,
      input.presenceId,
      input.depart,
    ],
  );
}

export interface SupervisionRow extends QueryResultRow {
  assignment_id: string;
  block_id: string;
  operation_id: string;
  role: string;
  space_name: string;
  starts_at: Date;
  ends_at: Date;
  assigned_at: Date;
  released_at: Date | null;
}

export function supervision(sql: Sql, limit: number, after: string | null) {
  return sql.query<SupervisionRow>(
    `SELECT assignment_id, block_id, operation_id, role, space_name,
            starts_at, ends_at, assigned_at, released_at
     FROM becomuna_auth.my_supervision($1, $2)`,
    [limit, after],
  );
}

export function presenceState(sql: Sql, id: string) {
  return sql.query<{ id: string; departed_at: Date | null }>(
    `SELECT id, departed_at
     FROM becomuna_auth.instruction_presence_state($1)`,
    [id],
  );
}

export interface SupervisionBlockRosterRow extends QueryResultRow {
  enrollment_id: string;
  person_id: string;
  given_name: string;
  family_name: string;
  presence_id: string | null;
  arrived_at: Date | null;
  on_site: boolean;
  departure: 'self' | 'release_required';
}

export function supervisionBlockRoster(
  sql: Sql,
  blockId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<SupervisionBlockRosterRow>(
    `SELECT enrollment_id,person_id,given_name,family_name,presence_id,arrived_at,on_site,
            departure
     FROM becomuna_auth.instruction_supervision_block_roster($1,$2,$3)`,
    [blockId, limit, after],
  );
}

export interface ReleaseCollectorRow extends QueryResultRow {
  authorization_id: string;
  collector_id: string;
  given_name: string;
  family_name: string;
  /** How the collector knows the child, in the guardian's words. */
  relationship: string | null;
}

/** Verified collectors for an open presence that requires release (0116). */
export function presenceReleaseCollectors(sql: Sql, presenceId: string) {
  return sql.query<ReleaseCollectorRow>(
    `SELECT authorization_id,collector_id,given_name,family_name,relationship
     FROM becomuna_auth.instruction_presence_release_collectors($1)`,
    [presenceId],
  );
}

export interface SessionSupervisionRow extends QueryResultRow {
  occurrence_id: string;
  event_id: string;
  delivery_mode: string;
  starts_at: Date;
  ends_at: Date;
  space_id: string | null;
  space_name: string | null;
  block_id: string | null;
  can_manage: boolean;
}

export function sessionSupervision(sql: Sql, occurrenceId: string) {
  return sql.query<SessionSupervisionRow>(
    `SELECT occurrence_id,event_id,delivery_mode,starts_at,ends_at,space_id,
            space_name,block_id,can_manage
     FROM becomuna_auth.instruction_session_supervision($1)`,
    [occurrenceId],
  );
}

export interface SupervisionBlockStaffRow extends QueryResultRow {
  supervision_staff_id: string;
  person_id: string;
  given_name: string;
  family_name: string;
  role: string;
  assigned_at: Date;
  released_at: Date | null;
  duty_state: string | null;
  replaces_id: string | null;
}

export function supervisionBlockStaff(
  sql: Sql,
  blockId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<SupervisionBlockStaffRow>(
    `SELECT supervision_staff_id,person_id,given_name,family_name,role,
            assigned_at,released_at,duty_state,replaces_id
     FROM becomuna_auth.instruction_supervision_block_staff($1,$2,$3)`,
    [blockId, limit, after],
  );
}

export interface SupervisionStaffCandidateRow extends QueryResultRow {
  staff_assignment_id: string;
  person_id: string;
  given_name: string;
  family_name: string;
  staff_role: string;
}

export function supervisionStaffCandidates(
  sql: Sql,
  blockId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<SupervisionStaffCandidateRow>(
    `SELECT staff_assignment_id,person_id,given_name,family_name,staff_role
     FROM becomuna_auth.instruction_supervision_staff_candidates($1,$2,$3)`,
    [blockId, limit, after],
  );
}

export function openDelivery(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    occurrenceId: string;
    runId: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.open_instructional_session($1, $2, $3, $4) AS id`,
    [input.sessionId, input.digest, input.occurrenceId, input.runId],
  );
}

export function finishDelivery(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    runId: string;
    eventId: string;
    requestId: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.finish_instructional_session($1, $2, $3, $4, $5) AS id`,
    [
      input.sessionId,
      input.digest,
      input.runId,
      input.eventId,
      input.requestId,
    ],
  );
}

export function acceptHandoff(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    blockId: string;
    outgoingId: string;
    incomingId: string;
    newPrimaryId: string;
    eventId: string;
    requestId: string;
    reason: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.accept_room_handoff($1, $2, $3, $4, $5, $6, $7, $8, $9) AS id`,
    [
      input.sessionId,
      input.digest,
      input.blockId,
      input.outgoingId,
      input.incomingId,
      input.newPrimaryId,
      input.eventId,
      input.requestId,
      input.reason,
    ],
  );
}

// These narrow projections are supplied by the WS-00 forward integration.
// Do not fall back to an unrestricted table query when they are unavailable.
export function deliveryScope(
  sql: Sql,
  occurrenceId: string,
  runId: string | null,
) {
  return sql.query<{
    class_id: string;
    organization_id: string;
    operation_id: string;
    site_id: string | null;
  }>(
    `SELECT class_id, organization_id, operation_id, site_id
       FROM becomuna_auth.instruction_delivery_scope($1, $2)`,
    [occurrenceId, runId],
  );
}

export function supervisionScope(sql: Sql, blockId: string) {
  return sql.query<{
    organization_id: string;
    operation_id: string;
    site_id: string;
  }>(
    `SELECT organization_id, operation_id, site_id
       FROM becomuna_auth.instruction_supervision_scope($1)`,
    [blockId],
  );
}

export function resourceScope(
  sql: Sql,
  kind:
    | 'run'
    | 'release'
    | 'participant'
    | 'connection'
    | 'supervision_staff'
    | 'block'
    | 'presence'
    | 'occurrence',
  resourceId: string,
) {
  return sql.query<{
    organization_id: string;
    operation_id: string;
    site_id: string | null;
  }>(
    `SELECT organization_id, operation_id, site_id
       FROM becomuna_auth.instruction_resource_scope($1, $2)`,
    [kind, resourceId],
  );
}

export interface ClassStaffInput {
  personId: string;
  assignmentId: string;
  role: string;
  validFrom: string;
  validTo?: string | null;
}

export interface OccurrenceInput {
  occurrenceId: string;
  eventId: string;
  calendarId?: string | null;
  title: string;
  startsAt: string;
  endsAt: string;
  acceptedClashes?: string[];
}

interface CommandScope {
  sessionId: string;
  digest: string;
  organizationId: string;
  operationId: string;
}

export function placeOperationStaff(
  sql: Sql,
  scope: CommandScope,
  input: ClassStaffInput,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.instruction_place_operation_staff($1,$2,$3,$4,$5,$6,$7,$8,$9) AS id',
    [
      scope.sessionId,
      scope.digest,
      scope.organizationId,
      scope.operationId,
      input.assignmentId,
      input.personId,
      input.role,
      input.validFrom,
      input.validTo ?? null,
    ],
  );
}

export function endOperationStaff(
  sql: Sql,
  scope: CommandScope,
  assignmentId: string,
  validTo: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.instruction_end_operation_staff($1,$2,$3,$4,$5,$6) AS id',
    [
      scope.sessionId,
      scope.digest,
      scope.organizationId,
      scope.operationId,
      assignmentId,
      validTo,
    ],
  );
}

export function assignClassStaff(
  sql: Sql,
  scope: CommandScope,
  classId: string,
  input: ClassStaffInput,
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.instruction_assign_class_staff(
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10
     ) AS id`,
    [
      scope.sessionId,
      scope.digest,
      classId,
      input.personId,
      input.assignmentId,
      input.role,
      input.validFrom,
      input.validTo ?? null,
      scope.organizationId,
      scope.operationId,
    ],
  );
}

export interface SessionActivityPlanRow extends QueryResultRow {
  session_activity_id: string;
  activity_id: string;
  title: string;
  kind: string;
  position: number;
}

export function sessionActivityPlan(sql: Sql, occurrenceId: string) {
  return sql.query<SessionActivityPlanRow>(
    `SELECT session_activity_id, activity_id, title, kind, position
     FROM becomuna_auth.instruction_read_session_activity_plan($1)`,
    [occurrenceId],
  );
}

export function syncSessionActivityPlan(
  sql: Sql,
  scope: Pick<CommandScope, 'sessionId' | 'digest'>,
  occurrenceId: string,
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.instruction_sync_session_activity_plan($1,$2,$3) AS id`,
    [scope.sessionId, scope.digest, occurrenceId],
  );
}

export function setSessionActivityPlan(
  sql: Sql,
  scope: Pick<CommandScope, 'sessionId' | 'digest'>,
  occurrenceId: string,
  activityIds: readonly string[],
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.instruction_set_session_activity_plan($1,$2,$3,$4) AS id`,
    [scope.sessionId, scope.digest, occurrenceId, activityIds],
  );
}

export function scheduleOccurrence(
  sql: Sql,
  scope: CommandScope,
  classId: string,
  input: OccurrenceInput,
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.schedule_class_session(
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12
     ) AS id`,
    [
      scope.sessionId,
      scope.digest,
      classId,
      input.occurrenceId,
      input.eventId,
      input.calendarId ?? null,
      input.title,
      input.startsAt,
      input.endsAt,
      scope.organizationId,
      scope.operationId,
      input.acceptedClashes ?? [],
    ],
  );
}

export function reserveRoom(
  sql: Sql,
  scope: CommandScope,
  occurrenceId: string,
  siteId: string | null,
  input: { spaceId: string; reservationId: string },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.instruction_reserve_room(
       $1,$2,$3,$4,$5,$6,$7,$8
     ) AS id`,
    [
      scope.sessionId,
      scope.digest,
      occurrenceId,
      input.spaceId,
      input.reservationId,
      scope.organizationId,
      scope.operationId,
      siteId,
    ],
  );
}

export interface ScheduleChangeInput {
  expectedStart: string;
  expectedEnd: string;
  startsAt?: string;
  endsAt?: string;
  acceptedClashes?: string[];
}

export function moveOccurrence(
  sql: Sql,
  scope: CommandScope,
  occurrenceId: string,
  input: ScheduleChangeInput,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.move_class_session($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS id',
    [
      scope.sessionId,
      scope.digest,
      occurrenceId,
      scope.organizationId,
      scope.operationId,
      input.expectedStart,
      input.expectedEnd,
      input.startsAt ?? null,
      input.endsAt ?? null,
      input.acceptedClashes ?? [],
    ],
  );
}

export function cancelOccurrence(
  sql: Sql,
  scope: CommandScope,
  occurrenceId: string,
  input: ScheduleChangeInput,
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.instruction_change_occurrence(
       $1,$2,$3,$4,$5,$6,$7,NULL,NULL,true
     ) AS id`,
    [
      scope.sessionId,
      scope.digest,
      occurrenceId,
      scope.organizationId,
      scope.operationId,
      input.expectedStart,
      input.expectedEnd,
    ],
  );
}

export function createSupervisionBlock(
  sql: Sql,
  scope: CommandScope,
  input: {
    blockId: string;
    eventId: string;
    spaceId: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.instruction_create_supervision_block(
       $1,$2,$3,$4,$5,$6,$7
     ) AS id`,
    [
      scope.sessionId,
      scope.digest,
      input.blockId,
      input.eventId,
      input.spaceId,
      scope.organizationId,
      scope.operationId,
    ],
  );
}

export function assignSupervisionStaff(
  sql: Sql,
  scope: CommandScope,
  blockId: string,
  input: {
    assignmentId: string;
    personId: string;
    supervisionStaffId: string;
    role: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.instruction_assign_supervision_staff(
       $1,$2,$3,$4,$5,$6,$7
     ) AS id`,
    [
      scope.sessionId,
      scope.digest,
      blockId,
      input.assignmentId,
      input.personId,
      input.supervisionStaffId,
      input.role,
    ],
  );
}

export function recordSupervisionDuty(
  sql: Sql,
  supervisionStaffId: string,
  input: {
    sessionId: string;
    digest: string;
    eventId: string;
    requestId: string;
    action: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.instruction_record_supervision_duty(
       $1,$2,$3,$4,$5,$6
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      supervisionStaffId,
      input.eventId,
      input.requestId,
      input.action,
    ],
  );
}

export function releaseActivity(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    runId: string;
    releaseId: string;
    sessionActivityId?: string | null;
    eventId: string;
    requestId: string;
    prompt: unknown;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.instruction_release_activity(
       $1,$2,$3,$4,$5,$6,$7,$8::jsonb
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      input.runId,
      input.releaseId,
      input.sessionActivityId ?? null,
      input.eventId,
      input.requestId,
      JSON.stringify(input.prompt),
    ],
  );
}

export function recordActivityResponse(
  sql: Sql,
  releaseId: string,
  input: {
    sessionId: string;
    digest: string;
    participantId: string;
    responseId: string;
    submissionId: string;
    response: unknown;
    assisted: boolean;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.instruction_record_activity_response(
       $1,$2,$3,$4,$5,$6,$7::jsonb,$8
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      releaseId,
      input.participantId,
      input.responseId,
      input.submissionId,
      JSON.stringify(input.response),
      input.assisted,
    ],
  );
}

export function recordParticipation(
  sql: Sql,
  runId: string,
  participantId: string,
  input: {
    sessionId: string;
    digest: string;
    evidenceId: string;
    kind: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.instruction_record_participation(
       $1,$2,$3,$4,$5,$6
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      runId,
      participantId,
      input.evidenceId,
      input.kind,
    ],
  );
}

export function registerDevice(
  sql: Sql,
  scope: CommandScope & { siteId: string },
  input: {
    deviceId: string;
    deviceDigest: string;
    label: string;
    category: string;
    managed: boolean;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.instruction_register_device(
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10
     ) AS id`,
    [
      scope.sessionId,
      scope.digest,
      input.deviceId,
      scope.siteId,
      scope.operationId,
      scope.organizationId,
      input.deviceDigest,
      input.label,
      input.category,
      input.managed,
    ],
  );
}

export function setPairing(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    runId: string;
    pairingDigest: string;
    ttlSeconds: number;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.instruction_set_pairing($1,$2,$3,$4,$5) AS id`,
    [
      input.sessionId,
      input.digest,
      input.runId,
      input.pairingDigest,
      input.ttlSeconds,
    ],
  );
}

export function pairDevice(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    runId: string;
    participantId: string;
    connectionId: string;
    clientId: string;
    deviceId: string;
    pairingDigest: string;
    deviceDigest: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.instruction_pair_registered_device(
       $1,$2,$3,$4,$5,$6,$7,$8,$9
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      input.runId,
      input.participantId,
      input.connectionId,
      input.clientId,
      input.deviceId,
      input.pairingDigest,
      input.deviceDigest,
    ],
  );
}

export interface SiteDeviceRow {
  device_id: string;
  label: string;
  category: string;
  managed: boolean;
  state: 'active' | 'suspended' | 'retired';
  registered_at: Date;
  last_seen_at: Date | null;
  open_connections: number;
}

type SiteScope = CommandScope & { siteId: string };

function siteArgs(scope: SiteScope) {
  return [
    scope.sessionId,
    scope.digest,
    scope.siteId,
    scope.operationId,
    scope.organizationId,
  ];
}

export function listSiteDevices(sql: Sql, scope: SiteScope) {
  return sql.query<SiteDeviceRow>(
    'SELECT * FROM becomuna_auth.list_site_devices($1,$2,$3,$4,$5)',
    siteArgs(scope),
  );
}

export function setSiteDeviceState(
  sql: Sql,
  scope: SiteScope,
  deviceId: string,
  state: string,
) {
  return sql.query<{ state: string }>(
    'SELECT becomuna_auth.set_site_device_state($1,$2,$3,$4,$5,$6,$7) AS state',
    [
      scope.sessionId,
      scope.digest,
      deviceId,
      scope.siteId,
      scope.operationId,
      scope.organizationId,
      state,
    ],
  );
}

export interface SiteDevicePolicyRow {
  policy_id: string;
  revision: number;
  shared_device_required: boolean;
  managed_assessments_required: boolean;
  idle_timeout_minutes: number;
  allowed_categories: string[];
  approved_by: string;
  valid_from: Date;
}

export function readSiteDevicePolicy(sql: Sql, scope: SiteScope) {
  return sql.query<SiteDevicePolicyRow>(
    'SELECT * FROM becomuna_auth.read_site_device_policy($1,$2,$3,$4,$5)',
    siteArgs(scope),
  );
}

export function setSiteDevicePolicy(
  sql: Sql,
  scope: SiteScope,
  input: {
    policyId: string;
    expectedRevision: number;
    sharedDeviceRequired: boolean;
    managedAssessmentsRequired: boolean;
    idleTimeoutMinutes: number;
    allowedCategories: string[];
  },
) {
  return sql.query<{ revision: number }>(
    `SELECT becomuna_auth.set_site_device_policy(
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb
     ) AS revision`,
    [
      scope.sessionId,
      scope.digest,
      input.policyId,
      scope.siteId,
      scope.operationId,
      scope.organizationId,
      input.expectedRevision,
      input.sharedDeviceRequired,
      input.managedAssessmentsRequired,
      input.idleTimeoutMinutes,
      JSON.stringify(input.allowedCategories),
    ],
  );
}

export function disconnectDevice(
  sql: Sql,
  input: { sessionId: string; digest: string; connectionId: string },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.instruction_disconnect_device($1,$2,$3) AS id`,
    [input.sessionId, input.digest, input.connectionId],
  );
}

export function checkoutPresence(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    presenceId: string;
    collectorId: string;
    authorizationId: string;
    eventId: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.instruction_checkout_presence(
       $1,$2,$3,$4,$5,$6
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      input.presenceId,
      input.collectorId,
      input.authorizationId,
      input.eventId,
    ],
  );
}

export interface SessionParticipantRow extends QueryResultRow {
  participant_id: string;
  enrollment_id: string;
  person_id: string;
  given_name: string;
  family_name: string;
}

export function sessionParticipants(
  sql: Sql,
  occurrenceId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<SessionParticipantRow>(
    `SELECT participant_id,enrollment_id,person_id,given_name,family_name
     FROM becomuna_auth.instruction_session_participants($1,$2,$3)`,
    [occurrenceId, limit, after],
  );
}

export interface FacilitatedSessionRow extends QueryResultRow {
  session_id: string;
  class_id: string;
  run_id: string | null;
  state: string;
  title: string;
  starts_at: Date;
  ends_at: Date;
  actual_start: Date | null;
  actual_end: Date | null;
  operation_id: string;
  site_id: string | null;
}

export function facilitatedSessions(
  sql: Sql,
  limit: number,
  after: string | null,
) {
  return sql.query<FacilitatedSessionRow>(
    `SELECT session_id,class_id,run_id,state,title,starts_at,ends_at,
            actual_start,actual_end,operation_id,site_id
    FROM becomuna_auth.my_facilitated_sessions($1,$2)`,
    [limit, after],
  );
}

export function staffedSession(sql: Sql, occurrenceId: string) {
  return sql.query<FacilitatedSessionRow & { delivery_mode: string }>(
    `SELECT session_id,class_id,run_id,state,title,starts_at,ends_at,
            actual_start,actual_end,operation_id,site_id,delivery_mode
    FROM becomuna_auth.my_staffed_session($1)`,
    [occurrenceId],
  );
}

export interface ClassroomState {
  runId: string;
  occurrenceId: string;
  classId: string;
  state: string;
  role: string;
  participantId: string | null;
  connectionId: string | null;
  openConnectionCount: number | null;
  pairingExpiresAt: string | null;
  media: { assetId: string; title: string; contentType: string }[];
  playback: {
    assetId: string;
    title: string;
    positionSeconds: number;
    sequence: number;
    occurredAt: string;
    serverTime: string;
    playing: boolean;
  } | null;
  connections: {
    id: string;
    participantId: string;
    connectedAt: string;
    lastContactAt: string | null;
    recentlySeen: boolean;
    deviceType: string;
  }[];
  sites: {
    id: string;
    name: string;
    personalAllowed: boolean;
    allowedCategories: string[];
  }[];
  activities: {
    id: string;
    title: string;
    body: string;
    releasedAt: string;
    closedAt: string | null;
    responseId: string | null;
    responseCount: number | null;
    options: string[];
    pollResults: { option: string; count: number }[];
  }[];
}

export function classroomState(sql: Sql, runId: string) {
  return sql.query<{ state: ClassroomState | null }>(
    'SELECT becomuna_auth.instruction_classroom_state($1) AS state',
    [runId],
  );
}

export function classroomPresentationState(
  sql: Sql,
  runId: string,
  pairingDigest: string,
) {
  return sql.query<{ state: ClassroomState | null }>(
    'SELECT becomuna_auth.instruction_classroom_presentation_state($1,$2) AS state',
    [runId, pairingDigest],
  );
}

export interface PersonalPairingInput {
  participantId: string;
  connectionId: string;
  clientId: string;
  siteId: string;
  category: string;
  pairingToken: string;
}

export function pairPersonalDevice(
  sql: Sql,
  input: Omit<PersonalPairingInput, 'pairingToken'> & {
    sessionId: string;
    digest: string;
    runId: string;
    pairingDigest: string;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.instruction_pair_personal_device($1,$2,$3,$4,$5,$6,$7,$8,$9) AS id',
    [
      input.sessionId,
      input.digest,
      input.runId,
      input.participantId,
      input.connectionId,
      input.clientId,
      input.siteId,
      input.category,
      input.pairingDigest,
    ],
  );
}

/** The running online session the caller may join, if there is one. */
export function joinableOnlineRun(
  sql: Sql,
  input: { sessionId: string; digest: string; occurrenceId: string },
) {
  return sql.query<{
    run_id: string;
    delivery_mode: string;
    connection_id: string | null;
  }>(
    `SELECT run_id, delivery_mode, connection_id
     FROM becomuna_auth.instruction_joinable_online_run($1,$2,$3)`,
    [input.sessionId, input.digest, input.occurrenceId],
  );
}

/** An enrolled learner joins a running online session from a client. */
export function joinOnlineSession(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    runId: string;
    connectionId: string;
    clientId: string;
  },
) {
  return sql.query<{ connection_id: string; participant_id: string }>(
    `SELECT connection_id, participant_id
     FROM becomuna_auth.instruction_join_online_session($1,$2,$3,$4,$5)`,
    [
      input.sessionId,
      input.digest,
      input.runId,
      input.connectionId,
      input.clientId,
    ],
  );
}

export function raiseHand(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    connectionId: string;
    raised: boolean;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.instruction_raise_hand($1,$2,$3,$4) AS id',
    [input.sessionId, input.digest, input.connectionId, input.raised],
  );
}

export function showResults(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    releaseId: string;
    shown: boolean;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.instruction_show_results($1,$2,$3,$4) AS id',
    [input.sessionId, input.digest, input.releaseId, input.shown],
  );
}

export function closeActivity(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    releaseId: string;
    eventId: string;
    requestId: string;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.instruction_close_activity($1,$2,$3,$4,$5) AS id',
    [
      input.sessionId,
      input.digest,
      input.releaseId,
      input.eventId,
      input.requestId,
    ],
  );
}

export interface ClassroomPlaybackInput {
  assetId: string;
  command: 'play' | 'pause' | 'seek';
  positionSeconds: number;
  eventId: string;
  requestId: string;
}

export function controlClassroomMedia(
  sql: Sql,
  input: ClassroomPlaybackInput & {
    sessionId: string;
    digest: string;
    runId: string;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.instruction_control_media($1,$2,$3,$4,$5,$6,$7,$8) AS id',
    [
      input.sessionId,
      input.digest,
      input.runId,
      input.assetId,
      input.command,
      input.positionSeconds,
      input.eventId,
      input.requestId,
    ],
  );
}

/**
 * Contact from a connection made by joining online. The id is null when the
 * connection belongs to a classroom device, which `heartbeatDevice` checks.
 */
export function heartbeatOnline(
  sql: Sql,
  input: { sessionId: string; digest: string; connectionId: string },
) {
  return sql.query<{ id: string | null }>(
    'SELECT becomuna_auth.instruction_online_heartbeat($1,$2,$3) AS id',
    [input.sessionId, input.digest, input.connectionId],
  );
}

export function heartbeatDevice(
  sql: Sql,
  input: { sessionId: string; digest: string; connectionId: string },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.instruction_device_heartbeat($1,$2,$3) AS id',
    [input.sessionId, input.digest, input.connectionId],
  );
}

export interface SessionAttendanceRow extends QueryResultRow {
  revision_id: string;
  participant_id: string;
  learner_id: string;
  state: string;
  recorded_by: string;
  observed_at: Date;
  is_current: boolean;
  supersedes_id: string | null;
}

export function sessionAttendanceHistory(
  sql: Sql,
  occurrenceId: string,
  limit: number,
  after: string | null,
  subjectId: string | null,
) {
  return sql.query<SessionAttendanceRow>(
    `SELECT revision_id, participant_id, learner_id, state, recorded_by,
            observed_at, is_current, supersedes_id
     FROM becomuna_auth.session_attendance_history($1,$2,$3,$4)`,
    [occurrenceId, limit, after, subjectId],
  );
}

/** Why learners were away, as recorded, for whoever may read or correct that
 * attendance; learners and families do not get it. Empty on a database without
 * the first-program migration. */
export async function sessionAbsenceReasons(
  sql: Sql,
  revisionIds: readonly (string | null)[],
): Promise<ReadonlyMap<string, string>> {
  const named = revisionIds.filter((id) => id !== null);
  if (
    !named.length ||
    !(await hasDatabaseFunction(
      sql,
      'becomuna_auth.session_absence_reasons(uuid[])',
    ))
  )
    return new Map();
  const { rows } = await sql.query<{ revision_id: string; reason: string }>(
    'SELECT * FROM becomuna_auth.session_absence_reasons($1::uuid[])',
    [named],
  );
  return new Map(rows.map((row) => [row.revision_id, row.reason]));
}

export interface SiteSessionAttendanceRow extends QueryResultRow {
  participant_id: string;
  occurrence_id: string;
  class_id: string;
  class_title: string;
  enrollment_id: string;
  learner_id: string;
  given_name: string;
  family_name: string;
  starts_at: Date;
  ends_at: Date;
  session_state: string;
  revision_id: string | null;
  attendance_state: string | null;
  run_id: string | null;
  verification_closes_at: Date | null;
  can_record: boolean;
  /** What the front desk recorded that touches this class. */
  desk: {
    kind: 'arrival' | 'departure';
    at: string;
    backAt: string | null;
    excused: boolean;
    suggested: 'absent' | 'excused' | 'late' | 'partial';
  } | null;
}

export function siteSessionAttendanceRoster(
  sql: Sql,
  operationId: string,
  siteId: string,
  date: string,
  limit: number,
  after: string | null,
) {
  return sql.query<SiteSessionAttendanceRow>(
    `SELECT participant_id, occurrence_id, class_id, class_title, enrollment_id,
            learner_id, given_name, family_name, starts_at, ends_at, session_state,
            revision_id, attendance_state, run_id, verification_closes_at, can_record, desk
     FROM becomuna_auth.site_session_attendance_roster($1,$2,$3,$4,$5)`,
    [operationId, siteId, date, limit, after],
  );
}

export function recordVerifiedSessionAttendance(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    participantId: string;
    revisionId: string;
    expectedHead: string | null;
    state: string;
    runId: string | null;
    explanation: string | null;
    siteId: string | null;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.record_attendance($1,$2,$3,$4,$5,$6,$7,$8,$9) AS id',
    [
      input.sessionId,
      input.digest,
      input.participantId,
      input.revisionId,
      input.expectedHead,
      input.state,
      input.runId,
      input.explanation,
      input.siteId,
    ],
  );
}

export function attendanceVerificationContext(sql: Sql, occurrenceId: string) {
  return sql.query<{
    requires_verification: boolean;
    run_id: string | null;
    closes_at: Date | null;
    verification_open: boolean;
  }>(
    'SELECT requires_verification, run_id, closes_at, verification_open FROM becomuna_auth.session_attendance_verification_context($1)',
    [occurrenceId],
  );
}
