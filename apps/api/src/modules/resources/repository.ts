import type { Sql } from '../../foundation/database.js';
import type { ResourceDescriptor } from '../../foundation/resource-resolution.js';

export interface ResourceCommand {
  sessionId: string;
  digest: string;
  organizationId: string;
}

interface ResourceRow {
  id: string;
  provider: string;
  resource_kind: string;
  external_key: string;
  version_id: string;
  revision: number;
  canonical_url: string;
  resolution_state: string;
  access_kind: string;
}

function commandArgs(command: ResourceCommand): string[] {
  return [command.sessionId, command.digest, command.organizationId];
}

export function registerResource(
  sql: Sql,
  command: ResourceCommand,
  resourceId: string,
  versionId: string,
  registration: {
    descriptor: ResourceDescriptor;
    envelope: string | null;
    fingerprint: string | null;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.register_external_resource($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) AS id',
    [
      ...commandArgs(command),
      resourceId,
      versionId,
      registration.descriptor.provider,
      registration.descriptor.kind,
      registration.descriptor.externalKey,
      registration.descriptor.canonicalUrl,
      registration.envelope,
      registration.descriptor.resolution,
      registration.fingerprint,
    ],
  );
}

export function readResource(
  sql: Sql,
  command: ResourceCommand,
  resourceId: string,
) {
  return sql.query<ResourceRow>(
    'SELECT * FROM becomuna_auth.read_external_resource($1,$2,$3,$4)',
    [...commandArgs(command), resourceId],
  );
}

export function registerMeeting(
  sql: Sql,
  command: ResourceCommand,
  resourceId: string,
  meetingId: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.register_virtual_meeting($1,$2,$3,$4,$5) AS id',
    [...commandArgs(command), resourceId, meetingId],
  );
}

export function attachMeeting(
  sql: Sql,
  command: ResourceCommand,
  eventId: string,
  meetingId: string,
  versionId: string,
  associationId: string,
  grantId: string | null,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.attach_event_virtual_meeting($1,$2,$3,$4,$5,$6,$7,$8) AS id',
    [
      ...commandArgs(command),
      eventId,
      meetingId,
      versionId,
      associationId,
      grantId,
    ],
  );
}

export interface ResourceGrantInput {
  granteeId: string;
  purpose: 'instruction' | 'meeting' | 'website' | 'distribution';
  validFrom: string;
  validTo: string | null;
}

export function issueGrant(
  sql: Sql,
  command: ResourceCommand,
  resourceId: string,
  grantId: string,
  input: ResourceGrantInput,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.issue_external_resource_grant($1,$2,$3,$4,$5,$6,$7,$8,$9) AS id',
    [
      ...commandArgs(command),
      resourceId,
      grantId,
      input.granteeId,
      input.purpose,
      input.validFrom,
      input.validTo,
    ],
  );
}

export function revokeGrant(
  sql: Sql,
  command: ResourceCommand,
  resourceId: string,
  grantId: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.revoke_external_resource_grant($1,$2,$3,$4,$5) AS id',
    [...commandArgs(command), resourceId, grantId],
  );
}

interface MeetingLaunchRow {
  association_id: string;
  meeting_id: string;
  resource_id: string;
  version_id: string;
  owner_id: string;
  provider: string;
  canonical_url: string;
  access_envelope: string | null;
}

export function occurrenceScope(sql: Sql, occurrenceId: string) {
  return sql.query<{
    organization_id: string;
    operation_id: string;
    site_id: string | null;
  }>(
    "SELECT * FROM becomuna_auth.instruction_resource_scope('occurrence',$1)",
    [occurrenceId],
  );
}

export function authorizeMeetingLaunch(
  sql: Sql,
  command: ResourceCommand,
  occurrenceId: string,
  operationId: string,
  siteId: string | null,
) {
  return sql.query<MeetingLaunchRow>(
    'SELECT * FROM becomuna_auth.authorize_class_session_meeting_launch($1,$2,$3,$4,$5,$6)',
    [
      command.sessionId,
      command.digest,
      occurrenceId,
      command.organizationId,
      operationId,
      siteId,
    ],
  );
}

/** Canonical native-media join authorization (migration 0132). */
export interface NativeMeetingJoinRow {
  owner_organization_id: string;
  room_instance_id: string;
  actor_person_id: string;
  connection_id: string;
  provider_connection_id: string;
  participation: 'viewer' | 'participant' | 'presenter';
  provider_room_name: string;
  provider_identity: string;
}

export function authorizeNativeMeetingJoin(
  sql: Sql,
  command: ResourceCommand,
  occurrenceId: string,
  operationId: string,
  siteId: string | null,
  requestId: string,
) {
  return sql.query<NativeMeetingJoinRow>(
    'SELECT * FROM becomuna_auth.authorize_native_class_session_media_join($1,$2,$3,$4,$5,$6,$7)',
    [
      command.sessionId,
      command.digest,
      occurrenceId,
      command.organizationId,
      operationId,
      siteId,
      requestId,
    ],
  );
}

export interface ClassSessionMeetingStatusRow {
  meeting_kind: 'none' | 'external' | 'native';
  can_join: boolean;
  can_manage: boolean;
  native_available: boolean;
}

function occurrenceArgs(
  command: ResourceCommand,
  occurrenceId: string,
  operationId: string,
  siteId: string | null,
) {
  return [
    command.sessionId,
    command.digest,
    occurrenceId,
    command.organizationId,
    operationId,
    siteId,
  ];
}

export function classSessionMeetingStatus(
  sql: Sql,
  command: ResourceCommand,
  occurrenceId: string,
  operationId: string,
  siteId: string | null,
) {
  return sql.query<ClassSessionMeetingStatusRow>(
    'SELECT * FROM becomuna_auth.class_session_meeting_status($1,$2,$3,$4,$5,$6)',
    occurrenceArgs(command, occurrenceId, operationId, siteId),
  );
}

export function provisionClassSessionNativeMeeting(
  sql: Sql,
  command: ResourceCommand,
  occurrenceId: string,
  operationId: string,
  siteId: string | null,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.provision_class_session_native_meeting($1,$2,$3,$4,$5,$6) AS id',
    occurrenceArgs(command, occurrenceId, operationId, siteId),
  );
}

export function detachClassSessionNativeMeeting(
  sql: Sql,
  command: ResourceCommand,
  occurrenceId: string,
  operationId: string,
  siteId: string | null,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.detach_class_session_native_meeting($1,$2,$3,$4,$5,$6) AS id',
    occurrenceArgs(command, occurrenceId, operationId, siteId),
  );
}

/** Organization event video (migration 0164): the calendar event id is the
 * only input; the database resolves the event, its organization and the
 * actor's standing, and needs no workspace selection. */
export interface EventCommand {
  sessionId: string;
  digest: string;
}

export interface OrganizationEventMeetingStatusRow {
  organization_id: string;
  meeting_kind: 'none' | 'external' | 'native';
  can_join: boolean;
  can_manage: boolean;
  native_available: boolean;
  starts_at: Date;
  ends_at: Date;
}

export function organizationEventMeetingStatus(
  sql: Sql,
  command: EventCommand,
  eventId: string,
) {
  return sql.query<OrganizationEventMeetingStatusRow>(
    'SELECT * FROM becomuna_auth.organization_event_meeting_status($1,$2,$3)',
    [command.sessionId, command.digest, eventId],
  );
}

export function provisionOrganizationEventNativeMeeting(
  sql: Sql,
  command: EventCommand,
  eventId: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.provision_organization_event_native_meeting($1,$2,$3) AS id',
    [command.sessionId, command.digest, eventId],
  );
}

export function detachOrganizationEventNativeMeeting(
  sql: Sql,
  command: EventCommand,
  eventId: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.detach_organization_event_native_meeting($1,$2,$3) AS id',
    [command.sessionId, command.digest, eventId],
  );
}

export function authorizeOrganizationEventNativeMeetingJoin(
  sql: Sql,
  command: EventCommand,
  eventId: string,
  requestId: string,
) {
  return sql.query<NativeMeetingJoinRow>(
    'SELECT * FROM becomuna_auth.authorize_native_organization_event_media_join($1,$2,$3,$4)',
    [command.sessionId, command.digest, eventId, requestId],
  );
}

export interface NativeMediaAccountRow {
  connection_id: string;
  state: 'active' | 'revoked';
  authorized_at: Date;
  revoked_at: Date | null;
}

export function readNativeMediaAccount(sql: Sql, command: ResourceCommand) {
  return sql.query<NativeMediaAccountRow>(
    'SELECT * FROM becomuna_auth.read_native_media_connection($1,$2,$3)',
    commandArgs(command),
  );
}

export function activateNativeMediaAccount(
  sql: Sql,
  command: ResourceCommand,
  connectionId: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.activate_native_media_connection($1,$2,$3,$4) AS id',
    [...commandArgs(command), connectionId],
  );
}

export function revokeNativeMediaAccount(
  sql: Sql,
  command: ResourceCommand,
  connectionId: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.revoke_native_media_connection($1,$2,$3,$4) AS id',
    [...commandArgs(command), connectionId],
  );
}

interface ResourceGrantRow {
  grant_id: string;
  resource_id: string;
  owner_id: string;
  grantee_id: string;
  purpose: ResourceGrantInput['purpose'];
  valid_from: Date;
  valid_to: Date | null;
  revoked_at: Date | null;
  state: string;
  provider: string;
  resource_kind: string;
  version_id: string;
  meeting_id: string | null;
  title: string | null;
}

export function listGrants(
  sql: Sql,
  command: ResourceCommand,
  direction: 'issued' | 'received',
  limit: number,
  after: string | null,
) {
  return sql.query<ResourceGrantRow>(
    'SELECT * FROM becomuna_auth.list_external_resource_grants($1,$2,$3,$4,$5,$6)',
    [...commandArgs(command), direction, limit, after],
  );
}

export interface OrganizationEventMeetingStateRow {
  organization_id: string;
  meeting_kind: 'none' | 'external' | 'native';
  can_join: boolean;
  can_manage: boolean;
  native_available: boolean;
  starts_at: Date;
  ends_at: Date;
  admission_required: boolean;
  admission: 'none' | 'waiting' | 'admitted' | 'denied' | 'removed';
  participation: 'presenter' | 'participant';
}

export function organizationEventMeetingState(
  sql: Sql,
  command: EventCommand,
  eventId: string,
) {
  return sql.query<OrganizationEventMeetingStateRow>(
    'SELECT * FROM becomuna_auth.organization_event_meeting_state($1,$2,$3)',
    [command.sessionId, command.digest, eventId],
  );
}

export function authorizeOrganizationEventMeetingJoin(
  sql: Sql,
  command: EventCommand,
  eventId: string,
  requestId: string,
) {
  return sql.query<NativeMeetingJoinRow>(
    'SELECT * FROM becomuna_auth.authorize_organization_event_meeting_join($1,$2,$3,$4)',
    [command.sessionId, command.digest, eventId, requestId],
  );
}

export function requestOrganizationEventMeetingAdmission(
  sql: Sql,
  command: EventCommand,
  eventId: string,
) {
  return sql.query<{ admission: string }>(
    'SELECT becomuna_auth.request_organization_event_meeting_admission($1,$2,$3) AS admission',
    [command.sessionId, command.digest, eventId],
  );
}

export function setOrganizationEventMeetingAdmission(
  sql: Sql,
  command: EventCommand,
  eventId: string,
  required: boolean,
) {
  return sql.query<{ admission_required: boolean }>(
    'SELECT becomuna_auth.set_organization_event_meeting_admission($1,$2,$3,$4) AS admission_required',
    [command.sessionId, command.digest, eventId, required],
  );
}

export function decideOrganizationEventMeetingAdmission(
  sql: Sql,
  command: EventCommand,
  eventId: string,
  personId: string,
  state: 'admitted' | 'denied' | 'removed',
  presenter: boolean,
) {
  return sql.query<{
    person_id: string;
    state: 'admitted' | 'denied' | 'removed';
    presenter: boolean;
    revoked_connections: number;
  }>(
    'SELECT * FROM becomuna_auth.decide_organization_event_meeting_admission($1,$2,$3,$4,$5,$6)',
    [command.sessionId, command.digest, eventId, personId, state, presenter],
  );
}

export interface OrganizationEventMeetingParticipantRow {
  person_id: string;
  display_name: string;
  invited: boolean;
  registration_id: string | null;
  registration_state:
    'registered' | 'attended' | 'cancelled' | 'no_show' | null;
  admission: 'waiting' | 'admitted' | 'denied' | 'removed' | null;
  presenter: boolean;
  first_joined_at: Date | null;
  last_seen_at: Date | null;
  connected: boolean;
  connected_seconds: number;
}

export function organizationEventMeetingParticipants(
  sql: Sql,
  command: EventCommand,
  eventId: string,
) {
  return sql.query<OrganizationEventMeetingParticipantRow>(
    'SELECT * FROM becomuna_auth.organization_event_meeting_participants($1,$2,$3)',
    [command.sessionId, command.digest, eventId],
  );
}

export function recordOrganizationEventAttendance(
  sql: Sql,
  command: EventCommand,
  eventId: string,
  registrationId: string,
  state: 'registered' | 'attended' | 'no_show',
) {
  return sql.query<{ state: string }>(
    'SELECT becomuna_auth.record_organization_event_attendance($1,$2,$3,$4,$5) AS state',
    [command.sessionId, command.digest, eventId, registrationId, state],
  );
}

export function organizationEventMeetingParticipantTarget(
  sql: Sql,
  command: EventCommand,
  eventId: string,
  personId: string,
) {
  return sql.query<{ provider_room_name: string; provider_identity: string }>(
    'SELECT * FROM becomuna_auth.organization_event_meeting_participant_target($1,$2,$3,$4)',
    [command.sessionId, command.digest, eventId, personId],
  );
}

export interface NativeMediaUsageRow {
  period_start: Date;
  period_end: Date;
  used_minutes: number;
  cap_minutes: number | null;
  state: 'none' | 'within' | 'warning' | 'reached';
  revision: number;
}

export function readNativeMediaUsage(sql: Sql, command: ResourceCommand) {
  return sql.query<NativeMediaUsageRow>(
    'SELECT * FROM becomuna_auth.read_native_media_usage($1,$2,$3)',
    commandArgs(command),
  );
}

export function setNativeMediaUsageCap(
  sql: Sql,
  command: ResourceCommand,
  minutes: number | null,
  revision: number,
) {
  return sql.query<NativeMediaUsageRow>(
    'SELECT * FROM becomuna_auth.set_native_media_usage_cap($1,$2,$3,$4,$5)',
    [...commandArgs(command), minutes, revision],
  );
}

/** Refuses a just-authorized connection when its organization has reached
 * its monthly cap; the caller's transaction then rolls the join back. */
export async function requireNativeMediaUsageAvailable(
  sql: Sql,
  command: EventCommand,
  connectionId: string,
) {
  await sql.query(
    'SELECT becomuna_auth.require_native_media_usage_available($1,$2,$3)',
    [command.sessionId, command.digest, connectionId],
  );
}

export interface AppointmentMeetingStateRow {
  organization_id: string;
  meeting_kind: 'none' | 'external' | 'native';
  can_join: boolean;
  can_manage: boolean;
  native_available: boolean;
  starts_at: Date;
  ends_at: Date;
}

export function appointmentMeetingState(
  sql: Sql,
  command: EventCommand,
  eventId: string,
) {
  return sql.query<AppointmentMeetingStateRow>(
    'SELECT * FROM becomuna_auth.appointment_meeting_state($1,$2,$3)',
    [command.sessionId, command.digest, eventId],
  );
}

export function provisionAppointmentNativeMeeting(
  sql: Sql,
  command: EventCommand,
  eventId: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.provision_appointment_native_meeting($1,$2,$3) AS id',
    [command.sessionId, command.digest, eventId],
  );
}

export function detachAppointmentNativeMeeting(
  sql: Sql,
  command: EventCommand,
  eventId: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.detach_appointment_native_meeting($1,$2,$3) AS id',
    [command.sessionId, command.digest, eventId],
  );
}

export function authorizeAppointmentMeetingJoin(
  sql: Sql,
  command: EventCommand,
  eventId: string,
  requestId: string,
) {
  return sql.query<NativeMeetingJoinRow>(
    'SELECT * FROM becomuna_auth.authorize_appointment_meeting_join($1,$2,$3,$4)',
    [command.sessionId, command.digest, eventId, requestId],
  );
}

/** One study group session, as its routes name it. */
export interface StudyGroupSessionPath {
  classId: string;
  groupId: string;
  occurrenceId: string;
}

const studyGroupSession = (
  command: EventCommand,
  path: StudyGroupSessionPath,
) => [
  command.sessionId,
  command.digest,
  path.classId,
  path.groupId,
  path.occurrenceId,
];

export function studyGroupSessionMeetingState(
  sql: Sql,
  command: EventCommand,
  path: StudyGroupSessionPath,
) {
  return sql.query<AppointmentMeetingStateRow>(
    'SELECT * FROM becomuna_auth.study_group_session_meeting_state($1,$2,$3,$4,$5)',
    studyGroupSession(command, path),
  );
}

export function provisionStudyGroupSessionNativeMeeting(
  sql: Sql,
  command: EventCommand,
  path: StudyGroupSessionPath,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.provision_study_group_session_native_meeting($1,$2,$3,$4,$5) AS id',
    studyGroupSession(command, path),
  );
}

export function detachStudyGroupSessionNativeMeeting(
  sql: Sql,
  command: EventCommand,
  path: StudyGroupSessionPath,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.detach_study_group_session_native_meeting($1,$2,$3,$4,$5) AS id',
    studyGroupSession(command, path),
  );
}

export function authorizeStudyGroupSessionMeetingJoin(
  sql: Sql,
  command: EventCommand,
  path: StudyGroupSessionPath,
  requestId: string,
) {
  return sql.query<NativeMeetingJoinRow>(
    'SELECT * FROM becomuna_auth.authorize_study_group_session_meeting_join($1,$2,$3,$4,$5,$6)',
    [...studyGroupSession(command, path), requestId],
  );
}

// Recordings of a native meeting (0174): an organization event or appointment
// by its calendar event id, or a Class Session by its occurrence id in the
// selected workspace.
export interface RecordingTarget {
  kind: 'event' | 'appointment' | 'session';
  subjectId: string;
  organizationId: string | null;
  operationId: string | null;
  siteId: string | null;
}

function targetArguments(target: RecordingTarget) {
  return [
    target.kind,
    target.subjectId,
    target.organizationId,
    target.operationId,
    target.siteId,
  ];
}

export function beginMeetingRecording(
  sql: Sql,
  command: EventCommand,
  target: RecordingTarget,
  recordingId: string,
  mode: RecordingMode,
) {
  return sql.query<{
    recording_id: string;
    state: OrganizationEventRecordingRow['state'];
    provider_room_name: string;
    object_key: string;
    provider_connection_id: string;
    mode: RecordingMode;
    provider_identity: string | null;
  }>(
    'SELECT * FROM becomuna_auth.begin_meeting_recording($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [
      command.sessionId,
      command.digest,
      ...targetArguments(target),
      recordingId,
      mode,
    ],
  );
}

export function confirmMeetingRecording(
  sql: Sql,
  command: EventCommand,
  recordingId: string,
  egressId: string,
) {
  return sql.query<{ state: string }>(
    'SELECT becomuna_auth.confirm_meeting_recording($1,$2,$3,$4) AS state',
    [command.sessionId, command.digest, recordingId, egressId],
  );
}

export function stopMeetingRecording(
  sql: Sql,
  command: EventCommand,
  target: RecordingTarget,
) {
  return sql.query<{ recording_id: string; egress_id: string | null }>(
    'SELECT * FROM becomuna_auth.stop_meeting_recording($1,$2,$3,$4,$5,$6,$7)',
    [command.sessionId, command.digest, ...targetArguments(target)],
  );
}

export function meetingRecordingState(
  sql: Sql,
  command: EventCommand,
  target: RecordingTarget,
) {
  return sql.query<{
    recording: boolean;
    can_record: boolean;
    mode: RecordingMode | null;
    room_allowed: boolean;
    host_name: string | null;
  }>(
    'SELECT * FROM becomuna_auth.meeting_recording_state($1,$2,$3,$4,$5,$6,$7)',
    [command.sessionId, command.digest, ...targetArguments(target)],
  );
}

/** The whole meeting, or only its host. */
export type RecordingMode = 'room' | 'host';

export interface OrganizationEventRecordingRow {
  recording_id: string;
  state:
    'starting' | 'recording' | 'stopping' | 'available' | 'failed' | 'expired';
  started_by_name: string;
  requested_at: Date;
  ended_at: Date | null;
  duration_ms: string | number | null;
  size_bytes: string | number | null;
  expires_at: Date | null;
  failure: string | null;
  mode: RecordingMode;
  recorded_name: string | null;
}

export function meetingRecordings(
  sql: Sql,
  command: EventCommand,
  target: RecordingTarget,
) {
  return sql.query<OrganizationEventRecordingRow>(
    'SELECT * FROM becomuna_auth.meeting_recordings($1,$2,$3,$4,$5,$6,$7)',
    [command.sessionId, command.digest, ...targetArguments(target)],
  );
}

export function authorizeMeetingRecordingDownload(
  sql: Sql,
  command: EventCommand,
  target: RecordingTarget,
  recordingId: string,
) {
  return sql.query<{ object_key: string }>(
    'SELECT becomuna_auth.authorize_meeting_recording_download($1,$2,$3,$4,$5,$6,$7,$8) AS object_key',
    [
      command.sessionId,
      command.digest,
      ...targetArguments(target),
      recordingId,
    ],
  );
}
