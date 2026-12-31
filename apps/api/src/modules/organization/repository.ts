import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';

export interface OrganizationRow extends QueryResultRow {
  id: string;
  name: string;
  legal_name: string | null;
  status: string;
  entity_ref_id: string;
}

export interface OrganizationSettingsRow extends QueryResultRow {
  contact_email: string | null;
  settings_timezone: string | null;
}

export interface OperationRow extends QueryResultRow {
  id: string;
  organization_id: string;
  name: string;
  kind: string;
  status: string;
  entity_ref_id: string;
}

export interface SiteRow extends QueryResultRow {
  id: string;
  organization_id: string;
  operation_id: string;
  name: string;
  kind: string;
  timezone: string;
  status: string;
  entity_ref_id: string;
}

export interface SiteOperationalRow extends SiteRow {
  revision: number;
}

export interface ListedSiteRow extends QueryResultRow {
  id: string;
  organization_id: string;
  name: string;
  kind: string;
  timezone: string;
  status: string;
  entity_ref_id: string;
}

export interface SpaceRow extends QueryResultRow {
  id: string;
  site_id: string;
  name: string;
  kind: string;
  status: string;
  capacity: number | null;
}

export interface InvitationRow extends QueryResultRow {
  assignment_id: string;
  person_id: string;
  account_id: string;
  organization_id: string;
  role_code: string;
  scope_kind: string;
  scope_id: string;
  email: string;
  state: string;
}

export interface StaffInvitationRow extends QueryResultRow {
  invitation_id: string;
  assignment_id: string;
  person_id: string;
  given_name: string;
  family_name: string;
  email: string;
  role_code: string;
  scope_kind: string;
  scope_id: string;
  state: 'invited' | 'accepted' | 'withdrawn' | 'superseded' | 'expired';
  created_at: Date;
  expires_at: Date;
  accepted_at: Date | null;
  withdrawn_at: Date | null;
}

export interface AssignmentRow extends QueryResultRow {
  assignment_id: string;
  person_id: string;
  role_code: string;
  scope_kind: string;
  scope_id: string;
  state: string;
  valid_from: Date | null;
}

export interface RoleReviewRow extends QueryResultRow {
  assignment_id: string;
  person_id: string;
  given_name: string;
  family_name: string;
  role_code: string;
  scope_kind: string;
  scope_id: string;
  state: string;
  valid_from: Date | null;
  valid_to: Date | null;
  revoked_at: Date | null;
}

export interface PersonRow extends QueryResultRow {
  assignment_id: string;
  person_id: string;
  given_name: string;
  family_name: string;
  role_code: string;
  scope_kind: string;
  scope_id: string;
  valid_from: Date;
  valid_to: Date | null;
}

export interface IdentityRow extends QueryResultRow {
  identity_id: string;
  person_id: string;
  issuer: string;
  account_status: string;
}

export interface NetworkRow extends QueryResultRow {
  id: string;
  organization_id: string;
  name: string;
  status: string;
  entity_ref_id: string;
}

export interface AffiliationRow extends QueryResultRow {
  id: string;
  type_code: string;
  state: string;
  source_kind: string;
  source_id: string;
  target_kind: string;
  target_id: string;
  valid_from: Date;
  valid_to: Date | null;
  accepted_by: string | null;
}

export interface TagRow extends QueryResultRow {
  id: string;
  organization_id: string;
  label: string;
}

export interface TagAssignmentRow extends QueryResultRow {
  id: string;
  tag_id: string;
  entity_ref_id: string;
  entity_kind: string;
  entity_id: string;
}

export interface RecordRow extends QueryResultRow {
  entity_ref_id: string;
  kind: string;
  entity_id: string;
  name: string;
}

export interface ChoiceRow extends QueryResultRow {
  id: string;
  channel: string;
  purpose: string;
  state: string;
}

export interface AccountRow extends QueryResultRow {
  person_id: string;
  account_id: string;
  status: string;
}

const sessionArgs = (sessionId: string, digest: string) => [sessionId, digest];

export function establishOrganization(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    name: string;
    legalName: string | null;
  },
) {
  return sql.query<OrganizationRow>(
    `SELECT id, name, legal_name, status, entity_ref_id
     FROM becomuna_auth.establish_organization($1, $2, $3, $4, $5)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.name,
      input.legalName,
    ],
  );
}

export function establishOperation(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    operationId: string;
    organizationId: string;
    name: string;
    kind: string;
  },
) {
  return sql.query<OperationRow>(
    `SELECT id, organization_id, name, kind, status, entity_ref_id
     FROM becomuna_auth.establish_operation($1, $2, $3, $4, $5, $6)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.operationId,
      input.organizationId,
      input.name,
      input.kind,
    ],
  );
}

export function establishSite(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    siteId: string;
    organizationId: string;
    operationId: string;
    name: string;
    kind: string;
    timezone: string;
  },
) {
  return sql.query<SiteRow>(
    `SELECT id, organization_id, operation_id, name, kind, timezone, status, entity_ref_id
     FROM becomuna_auth.establish_site($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.siteId,
      input.organizationId,
      input.operationId,
      input.name,
      input.kind,
      input.timezone,
    ],
  );
}

export function establishSpace(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    spaceId: string;
    organizationId: string;
    siteId: string;
    name: string;
    kind: string;
    capacity: number | null;
  },
) {
  return sql.query<SpaceRow>(
    `SELECT id, site_id, name, kind, status, capacity
     FROM becomuna_auth.establish_space($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.spaceId,
      input.organizationId,
      input.siteId,
      input.name,
      input.kind,
      input.capacity,
    ],
  );
}

export function retireSpace(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    spaceId: string;
  },
) {
  return sql.query<SpaceRow>(
    `SELECT id, site_id, name, kind, status, capacity
     FROM becomuna_auth.retire_space($1, $2, $3, $4)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.spaceId,
    ],
  );
}

export function inviteStaff(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    assignmentId: string;
    personId: string;
    accountId: string;
    grantId: string;
    contactId: string;
    organizationId: string;
    givenName: string;
    familyName: string;
    email: string;
    roleCode: string;
    scopeKind: string;
    scopeId: string;
  },
) {
  return sql.query<InvitationRow>(
    `SELECT assignment_id, person_id, account_id, organization_id, role_code,
            scope_kind, scope_id, email, state
     FROM becomuna_auth.invite_staff($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.assignmentId,
      input.personId,
      input.accountId,
      input.grantId,
      input.contactId,
      input.organizationId,
      input.givenName,
      input.familyName,
      input.email,
      input.roleCode,
      input.scopeKind,
      input.scopeId,
    ],
  );
}

export function issueNativeInvitation(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    invitationId: string;
    assignmentId: string;
    organizationId: string;
    personId: string;
    email: string;
    tokenDigest: string;
    expiresAt: Date;
  },
) {
  return sql.query<{
    invitation_id: string;
    account_id: string;
    person_id: string;
    email: string;
    expires_at: Date;
  }>(
    `SELECT invitation_id, account_id, person_id, email, expires_at
     FROM becomuna_auth.issue_native_access_invitation($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.invitationId,
      input.assignmentId,
      input.organizationId,
      input.personId,
      input.email,
      input.tokenDigest,
      input.expiresAt,
    ],
  );
}

export function withdrawNativeInvitation(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    invitationId: string;
    assignmentId: string;
  },
) {
  return sql.query<{
    invitation_id: string;
    assignment_id: string;
    state: 'withdrawn';
    withdrawn_at: Date;
  }>(
    `SELECT invitation_id, assignment_id, state, withdrawn_at
       FROM becomuna_auth.withdraw_native_access_invitation($1, $2, $3, $4, $5)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.invitationId,
      input.assignmentId,
    ],
  );
}

export function listStaffInvitations(
  sql: Sql,
  organizationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<StaffInvitationRow>(
    `SELECT invitation_id, assignment_id, person_id, given_name, family_name,
            email, role_code, scope_kind, scope_id, state, created_at,
            expires_at, accepted_at, withdrawn_at
       FROM becomuna_auth.list_staff_invitations($1, $2, $3)`,
    [organizationId, limit, after],
  );
}

export function bindIdentity(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    identityId: string;
    organizationId: string;
    personId: string;
    issuer: string;
    subject: string;
    verifiedEmail: string | null;
  },
) {
  return sql.query<IdentityRow>(
    `SELECT identity_id, person_id, issuer, account_status
     FROM becomuna_auth.bind_staff_identity($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.identityId,
      input.organizationId,
      input.personId,
      input.issuer,
      input.subject,
      input.verifiedEmail,
    ],
  );
}

export function acceptRole(
  sql: Sql,
  input: { sessionId: string; digest: string; assignmentId: string },
) {
  return sql.query<AssignmentRow>(
    `SELECT assignment_id, 'active' AS role_code, state, valid_from,
            NULL::text AS scope_kind, NULL::uuid AS scope_id, NULL::uuid AS person_id
     FROM becomuna_auth.accept_role_assignment($1, $2, $3)`,
    [...sessionArgs(input.sessionId, input.digest), input.assignmentId],
  );
}

export function revokeRole(
  sql: Sql,
  input: { sessionId: string; digest: string; assignmentId: string },
) {
  return sql.query<{
    assignment_id: string;
    state: string;
    revoked_at: Date;
  }>(
    `SELECT assignment_id, state, revoked_at
     FROM becomuna_auth.revoke_role_assignment($1, $2, $3)`,
    [...sessionArgs(input.sessionId, input.digest), input.assignmentId],
  );
}

export function assignRole(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    assignmentId: string;
    organizationId: string;
    personId: string;
    roleCode: string;
    scopeKind: string;
    scopeId: string;
  },
) {
  return sql.query<AssignmentRow>(
    `SELECT assignment_id, person_id, role_code, scope_kind, scope_id, state, valid_from
     FROM becomuna_auth.assign_role($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.assignmentId,
      input.organizationId,
      input.personId,
      input.roleCode,
      input.scopeKind,
      input.scopeId,
    ],
  );
}

export function listOrganizations(
  sql: Sql,
  limit: number,
  after: string | null,
) {
  return sql.query<OrganizationRow>(
    `SELECT id, name, NULL::text AS legal_name, status, entity_ref_id
     FROM becomuna_auth.list_organizations($1, $2)`,
    [limit, after],
  );
}

export function getOrganization(sql: Sql, organizationId: string) {
  return sql.query<OrganizationRow>(
    `SELECT id, name, legal_name, status, entity_ref_id
     FROM becomuna_auth.get_organization($1)`,
    [organizationId],
  );
}

export function getOrganizationSettings(sql: Sql, organizationId: string) {
  return sql.query<OrganizationSettingsRow>(
    `SELECT contact_email, settings_timezone
     FROM becomuna_auth.get_organization_settings($1)`,
    [organizationId],
  );
}

export function updateOrganizationSettings(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    eventId: string;
    email: string;
    timezone: string;
  },
) {
  return sql.query<OrganizationSettingsRow>(
    `SELECT contact_email, settings_timezone
     FROM becomuna_auth.update_organization_settings($1, $2, $3, $4, $5, $6)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.eventId,
      input.email,
      input.timezone,
    ],
  );
}

export function listOperations(
  sql: Sql,
  organizationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<OperationRow>(
    `SELECT id, organization_id, name, kind, status, entity_ref_id
     FROM becomuna_auth.list_operations($1, $2, $3)`,
    [organizationId, limit, after],
  );
}

export function getSite(sql: Sql, organizationId: string, siteId: string) {
  return sql.query<SiteOperationalRow>(
    `SELECT id, organization_id, operation_id, name, kind, timezone, status,
            entity_ref_id, revision
     FROM becomuna_auth.get_site($1, $2)`,
    [organizationId, siteId],
  );
}

export function transitionSite(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    siteId: string;
    eventId: string;
    expectedRevision: number;
    action: 'close' | 'reopen';
  },
) {
  return sql.query<SiteOperationalRow>(
    `SELECT id, organization_id, operation_id, name, kind, timezone, status,
            entity_ref_id, revision
     FROM becomuna_auth.transition_site($1, $2, $3, $4, $5, $6, $7)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.siteId,
      input.eventId,
      input.expectedRevision,
      input.action,
    ],
  );
}

export function listSites(
  sql: Sql,
  organizationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<ListedSiteRow>(
    `SELECT id, organization_id, name, kind, timezone, status, entity_ref_id
     FROM becomuna_auth.list_sites($1, $2, $3)`,
    [organizationId, limit, after],
  );
}

export function listSpaces(
  sql: Sql,
  organizationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<SpaceRow>(
    `SELECT id, site_id, name, kind, status, capacity
     FROM becomuna_auth.list_spaces($1, $2, $3)`,
    [organizationId, limit, after],
  );
}

export function listPeople(
  sql: Sql,
  organizationId: string,
  limit: number,
  after: string | null,
  roleCode: string | null,
  name: string | null,
) {
  return sql.query<PersonRow>(
    `SELECT assignment_id, person_id, given_name, family_name, role_code,
            scope_kind, scope_id, valid_from, valid_to
     FROM becomuna_auth.list_people($1, $2, $3, $4, $5)`,
    [organizationId, limit, after, roleCode, name],
  );
}

export type PersonDirectoryRow = {
  person_id: string;
  given_name: string;
  family_name: string;
  preferred_name: string | null;
  roles: {
    assignmentId: string;
    roleCode: string;
    scopeKind: string;
    scopeId: string;
    state: 'pending' | 'active' | 'scheduled';
  }[];
  enrollment_state: 'enrolled' | 'former' | null;
};

export function personDirectory(
  sql: Sql,
  organizationId: string,
  limit: number,
  after: string | null,
  filters: {
    roleCode: string | null;
    name: string | null;
    siteId: string | null;
    state: 'active' | 'pending' | 'former' | null;
  },
) {
  return sql.query<PersonDirectoryRow>(
    `SELECT person_id, given_name, family_name, preferred_name, roles, enrollment_state
     FROM becomuna_auth.organization_person_directory($1, $2, $3, $4, $5, $6, $7)`,
    [
      organizationId,
      limit,
      after,
      filters.roleCode,
      filters.name,
      filters.siteId,
      filters.state,
    ],
  );
}

/** The people the reader may name as a learner's guardian. */
export function guardianChoices(
  sql: Sql,
  organizationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    person_id: string;
    given_name: string;
    family_name: string;
  }>(
    `SELECT person_id, given_name, family_name
     FROM becomuna_auth.list_guardian_choices($1, $2, $3)`,
    [organizationId, limit, after],
  );
}

export type PersonScheduleRow = {
  event_id: string;
  source_kind: 'teaching' | 'learning' | 'supervision' | 'conference';
  source_id: string;
  class_id: string | null;
  title: string;
  event_state: string;
  operation_id: string;
  starts_at: Date;
  ends_at: Date;
  timezone: string;
};

/** Organization calendar events a person teaches, attends, supervises or meets in. */
export function organizationPersonSchedule(
  sql: Sql,
  organizationId: string,
  personId: string,
  start: string,
  end: string,
) {
  return sql.query<PersonScheduleRow>(
    `SELECT event_id, source_kind, source_id, class_id, title, event_state,
            operation_id, starts_at, ends_at, timezone
     FROM becomuna_auth.organization_person_schedule($1, $2, $3, $4)`,
    [organizationId, personId, start, end],
  );
}

type JsonRecords = Record<string, unknown>[];

export type PersonDetailsRow = {
  adult: boolean | null;
  teaching_load: JsonRecords;
  class_age: JsonRecords;
  collectors: JsonRecords | null;
  custody_hold: boolean | null;
  communication: {
    quietHours: { startsAt: string; endsAt: string; timeZone: string } | null;
    preferences: { channel: string; purpose: string; state: string }[];
  } | null;
  audit: JsonRecords | null;
  admissions: JsonRecords | null;
  purchases: JsonRecords | null;
  invoices: JsonRecords | null;
  credentials: JsonRecords | null;
  qualifications: JsonRecords | null;
  can_offboard: boolean;
  can_record_qualifications: boolean;
  can_add_guardian: boolean;
};

/** Workload, safety, communication, audit, finance and professional records. */
export function organizationPersonDetails(
  sql: Sql,
  organizationId: string,
  personId: string,
) {
  return sql.query<PersonDetailsRow>(
    `SELECT adult, teaching_load, class_age, collectors, custody_hold,
            communication, audit, admissions, purchases, invoices, credentials,
            qualifications, can_offboard, can_record_qualifications,
            can_add_guardian
     FROM becomuna_auth.organization_person_details($1, $2)`,
    [organizationId, personId],
  );
}

export function setRoleAssignmentEnd(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    assignmentId: string;
    validTo: string | null;
  },
) {
  return sql.query<{ assignment_id: string; valid_to: Date | null }>(
    `SELECT assignment_id, valid_to
     FROM becomuna_auth.set_role_assignment_end($1, $2, $3, $4, $5)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.assignmentId,
      input.validTo,
    ],
  );
}

export function offboardOrganizationPerson(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    personId: string;
    reason: string;
  },
) {
  return sql.query<{
    person_id: string;
    ended_class_staffing: number;
    ended_placements: number;
    revoked_roles: number;
  }>(
    `SELECT person_id, ended_class_staffing, ended_placements, revoked_roles
     FROM becomuna_auth.offboard_organization_person($1, $2, $3, $4, $5)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.personId,
      input.reason,
    ],
  );
}

export function recordProfessionalQualification(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    qualificationId: string;
    organizationId: string;
    personId: string;
    kind: string;
    title: string;
    issuer: string;
    identifier: string | null;
    validFrom: string;
    validTo: string | null;
    verified: boolean;
  },
) {
  return sql.query<{ qualification_id: string; state: string }>(
    `SELECT qualification_id, state
     FROM becomuna_auth.record_professional_qualification(
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.qualificationId,
      input.organizationId,
      input.personId,
      input.kind,
      input.title,
      input.issuer,
      input.identifier,
      input.validFrom,
      input.validTo,
      input.verified,
    ],
  );
}

export function decideProfessionalQualification(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    qualificationId: string;
    decision: 'verify' | 'revoke';
    reason: string | null;
  },
) {
  return sql.query<{ qualification_id: string; state: string }>(
    `SELECT qualification_id, state
     FROM becomuna_auth.decide_professional_qualification($1, $2, $3, $4, $5, $6)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.qualificationId,
      input.decision,
      input.reason,
    ],
  );
}

export function expiringQualifications(
  sql: Sql,
  organizationId: string,
  withinDays: number,
) {
  return sql.query<{
    qualification_id: string;
    person_id: string;
    given_name: string;
    family_name: string;
    kind: string;
    title: string | null;
    valid_to: Date;
    expired: boolean;
  }>(
    `SELECT qualification_id, person_id, given_name, family_name, kind, title,
            valid_to, expired
     FROM becomuna_auth.organization_expiring_qualifications($1, $2)`,
    [organizationId, withinDays],
  );
}

export type OrganizationPersonRow = {
  person_id: string;
  given_name: string;
  family_name: string;
  preferred_name: string | null;
  person_status: string;
  person_created_at: Date;
  can_manage: boolean;
  email: string | null;
  account_id: string | null;
  account_status: string | null;
  account_disabled_at: Date | null;
  roles: Record<string, unknown>[];
  guardians: Record<string, unknown>[];
  dependents: Record<string, unknown>[];
  operation_staff: Record<string, unknown>[];
  class_staff: Record<string, unknown>[];
  program_enrollments: Record<string, unknown>[];
  class_enrollments: Record<string, unknown>[];
  academic_records: Record<string, unknown>[];
  operation_profiles: Record<string, unknown>[];
};

/** One person's records inside an organization, narrowed to what the actor reads. */
export function organizationPerson(
  sql: Sql,
  organizationId: string,
  personId: string,
) {
  return sql.query<OrganizationPersonRow>(
    `SELECT person_id, given_name, family_name, preferred_name, person_status,
            person_created_at, can_manage, email, account_id, account_status,
            account_disabled_at, roles, guardians, dependents, operation_staff,
            class_staff, program_enrollments, class_enrollments, academic_records,
            operation_profiles
     FROM becomuna_auth.organization_person($1, $2)`,
    [organizationId, personId],
  );
}

/** A managed person's recent notification email deliveries, without content. */
export function organizationPersonNotificationDeliveries(
  sql: Sql,
  organizationId: string,
  personId: string,
) {
  return sql.query<{
    delivery_id: string;
    created_at: Date;
    title: string | null;
    message_class: string | null;
    state: string;
    attempts: number;
    last_reason: string | null;
    email_status: string;
  }>(
    `SELECT delivery_id, created_at, title, message_class, state, attempts,
            last_reason, email_status
     FROM becomuna_auth.organization_person_notification_deliveries($1, $2)`,
    [organizationId, personId],
  );
}

/** People already in this organization under an email address the actor manages. */
export function organizationPersonByEmail(
  sql: Sql,
  organizationId: string,
  email: string,
) {
  return sql.query<{
    person_id: string;
    given_name: string;
    family_name: string;
    established: boolean;
  }>(
    `SELECT person_id, given_name, family_name, established
     FROM becomuna_auth.organization_person_by_email($1, $2)`,
    [organizationId, email],
  );
}

export function listRoleAssignments(
  sql: Sql,
  organizationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<RoleReviewRow>(
    `SELECT assignment_id, person_id, given_name, family_name, role_code, scope_kind,
            scope_id, state, valid_from, valid_to, revoked_at
     FROM becomuna_auth.list_role_assignments($1, $2, $3)`,
    [organizationId, limit, after],
  );
}

export function establishNetwork(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    networkId: string;
    organizationId: string;
    name: string;
  },
) {
  return sql.query<NetworkRow>(
    `SELECT id, organization_id, name, status, entity_ref_id
     FROM becomuna_auth.establish_network($1, $2, $3, $4, $5)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.networkId,
      input.organizationId,
      input.name,
    ],
  );
}

export function listNetworks(
  sql: Sql,
  organizationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<NetworkRow>(
    `SELECT id, organization_id, name, status, entity_ref_id
     FROM becomuna_auth.list_networks($1, $2, $3)`,
    [organizationId, limit, after],
  );
}

export interface RecordChoiceRow extends QueryResultRow {
  id: string;
  label: string;
  detail: string | null;
  state: string | null;
  related_id: string | null;
  reference: string | null;
  occurs_at: Date | null;
}

export function listRecordChoices(
  sql: Sql,
  input: {
    organizationId: string;
    kind: string;
    relatedId: string | null;
    search: string | null;
    limit: number;
    after: string | null;
  },
) {
  return sql.query<RecordChoiceRow>(
    `SELECT id, label, detail, state, related_id, reference, occurs_at
     FROM becomuna_auth.list_record_choices($1, $2, $3, $4, $5, $6)`,
    [
      input.organizationId,
      input.kind,
      input.relatedId,
      input.search,
      input.limit,
      input.after,
    ],
  );
}

export function proposeAffiliation(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    relationshipId: string;
    typeCode: string;
    sourceOrganizationId: string;
    targetKind: string;
    targetId: string;
  },
) {
  return sql.query<AffiliationRow>(
    `SELECT id, type_code, state, source_kind, source_id, target_kind, target_id,
            valid_from, valid_to, accepted_by
     FROM becomuna_auth.propose_affiliation($1, $2, $3, $4, $5, $6, $7)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.relationshipId,
      input.typeCode,
      input.sourceOrganizationId,
      input.targetKind,
      input.targetId,
    ],
  );
}

export function acceptAffiliation(
  sql: Sql,
  input: { sessionId: string; digest: string; relationshipId: string },
) {
  return sql.query<AffiliationRow>(
    `SELECT id, NULL::text AS type_code, state, NULL::text AS source_kind, NULL::uuid AS source_id,
            NULL::text AS target_kind, NULL::uuid AS target_id, valid_from, NULL::timestamptz AS valid_to,
            accepted_by
     FROM becomuna_auth.accept_affiliation($1, $2, $3)`,
    [...sessionArgs(input.sessionId, input.digest), input.relationshipId],
  );
}

export function revokeAffiliation(
  sql: Sql,
  input: { sessionId: string; digest: string; relationshipId: string },
) {
  return sql.query<{ id: string; state: string; valid_to: Date | null }>(
    `SELECT id, state, valid_to FROM becomuna_auth.revoke_affiliation($1, $2, $3)`,
    [...sessionArgs(input.sessionId, input.digest), input.relationshipId],
  );
}

export function listAffiliations(
  sql: Sql,
  organizationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<AffiliationRow>(
    `SELECT id, type_code, state, source_kind, source_id, target_kind, target_id,
            valid_from, valid_to, NULL::uuid AS accepted_by
     FROM becomuna_auth.list_affiliations($1, $2, $3)`,
    [organizationId, limit, after],
  );
}

export function establishTag(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    tagId: string;
    organizationId: string;
    label: string;
  },
) {
  return sql.query<TagRow>(
    `SELECT id, organization_id, label
     FROM becomuna_auth.establish_tag($1, $2, $3, $4, $5)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.tagId,
      input.organizationId,
      input.label,
    ],
  );
}

export function listTags(
  sql: Sql,
  organizationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<TagRow>(
    `SELECT id, organization_id, label FROM becomuna_auth.list_tags($1, $2, $3)`,
    [organizationId, limit, after],
  );
}

export function assignTag(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    entityTagId: string;
    organizationId: string;
    tagId: string;
    kind: string;
    entityId: string;
  },
) {
  return sql.query<TagAssignmentRow>(
    `SELECT id, tag_id, entity_ref_id, entity_kind, entity_id
     FROM becomuna_auth.assign_tag($1, $2, $3, $4, $5, $6, $7)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.entityTagId,
      input.organizationId,
      input.tagId,
      input.kind,
      input.entityId,
    ],
  );
}

export function removeTag(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    entityTagId: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.remove_tag($1, $2, $3, $4) AS id`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.entityTagId,
    ],
  );
}

export function listRecords(
  sql: Sql,
  organizationId: string,
  tagId: string | null,
  limit: number,
  after: string | null,
) {
  return sql.query<RecordRow>(
    `SELECT entity_ref_id, kind, entity_id, name
     FROM becomuna_auth.list_records($1, $2, $3, $4)`,
    [organizationId, tagId, limit, after],
  );
}

export function setChannelChoice(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    choiceId: string;
    channel: string;
    purpose: string;
    state: string;
  },
) {
  return sql.query<ChoiceRow>(
    `SELECT id, channel, purpose, state
     FROM becomuna_auth.set_channel_choice($1, $2, $3, $4, $5, $6)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.choiceId,
      input.channel,
      input.purpose,
      input.state,
    ],
  );
}

export function listChannelChoices(
  sql: Sql,
  limit: number,
  after: string | null,
) {
  return sql.query<ChoiceRow>(
    `SELECT id, channel, purpose, state
     FROM becomuna_auth.list_channel_choices($1, $2)`,
    [limit, after],
  );
}

export function organizationAccount(
  sql: Sql,
  organizationId: string,
  personId: string,
) {
  return sql.query<AccountRow>(
    `SELECT person_id, account_id, status
     FROM becomuna_auth.organization_account($1, $2)`,
    [organizationId, personId],
  );
}

export function suspendOrganizationAccess(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    personId: string;
  },
) {
  return sql.query<{
    person_id: string;
    organization_id: string;
    access: string;
    account_status: string;
  }>(
    `SELECT person_id, organization_id, access, account_status
     FROM becomuna_auth.suspend_organization_access($1, $2, $3, $4)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.personId,
    ],
  );
}

export function restoreOrganizationAccess(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    personId: string;
  },
) {
  return sql.query<{
    person_id: string;
    organization_id: string;
    access: string;
  }>(
    `SELECT person_id, organization_id, access
     FROM becomuna_auth.restore_organization_access($1, $2, $3, $4)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.personId,
    ],
  );
}

export function establishGuardianAuthority(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    authorityId: string;
    organizationId: string;
    guardianId: string;
    dependentId: string;
    scope: Record<string, unknown>;
  },
) {
  return sql.query<{
    authority_id: string;
    guardian_id: string;
    dependent_id: string;
    scope: Record<string, unknown>;
  }>(
    `SELECT authority_id, guardian_id, dependent_id, scope
     FROM becomuna_auth.establish_guardian_authority($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.authorityId,
      input.organizationId,
      input.guardianId,
      input.dependentId,
      JSON.stringify(input.scope),
    ],
  );
}

export function upsertPersonOperationProfile(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    profileId: string;
    organizationId: string;
    operationId: string;
    personId: string;
    displayName: string;
    birthDate: string | null;
    localIdentifier: string | null;
  },
) {
  return sql.query<{
    id: string;
    person_id: string;
    operation_id: string;
    display_name: string;
    local_identifier: string | null;
  }>(
    `SELECT id, person_id, operation_id, display_name, local_identifier
     FROM becomuna_auth.upsert_person_operation_profile($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.profileId,
      input.organizationId,
      input.operationId,
      input.personId,
      input.displayName,
      input.birthDate,
      input.localIdentifier,
    ],
  );
}

export function listPersonOperationProfiles(
  sql: Sql,
  organizationId: string,
  operationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    id: string;
    person_id: string;
    operation_id: string;
    display_name: string;
    birth_date: string | null;
    local_identifier: string | null;
  }>(
    `SELECT id, person_id, operation_id, display_name, birth_date, local_identifier
     FROM becomuna_auth.list_person_operation_profiles($1, $2, $3, $4)`,
    [organizationId, operationId, limit, after],
  );
}

export function setAccountStatus(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    personId: string;
    status: 'active' | 'disabled';
  },
) {
  return sql.query<AccountRow>(
    `SELECT person_id, account_id, status
     FROM becomuna_auth.set_account_status($1, $2, $3, $4, $5)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.personId,
      input.status,
    ],
  );
}

interface FriendlySiteIdentityRow extends QueryResultRow {
  organization_id: string;
  site_id: string;
  organization_slug: string;
  site_slug: string;
}

export function claimFriendlySiteIdentity(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    siteId: string;
    organizationSlug: string;
    siteSlug: string;
  },
) {
  return sql.query<FriendlySiteIdentityRow>(
    'SELECT * FROM becomuna_auth.claim_friendly_site_identity($1,$2,$3,$4,$5,$6)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.siteId,
      input.organizationSlug,
      input.siteSlug,
    ],
  );
}

export function resolveFriendlySiteIdentity(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationSlug: string;
    siteSlug: string;
    organizationId: string | null;
    operationId: string | null;
    siteId: string | null;
  },
) {
  return sql.query<FriendlySiteIdentityRow>(
    'SELECT * FROM becomuna_auth.resolve_friendly_site_identity($1,$2,$3,$4,$5,$6,$7)',
    [
      input.sessionId,
      input.digest,
      input.organizationSlug,
      input.siteSlug,
      input.organizationId,
      input.operationId,
      input.siteId,
    ],
  );
}

export interface ProfileChange {
  id: string;
  expected: {
    siteId: string;
    organizationId: string;
    profileRevision: string | null;
    name: string;
    timezone: string;
    status: string;
  };
  name: string;
  timezone: string;
}

type SiteProfile = ProfileChange['expected'] & {
  organizationName: string;
  kind: string;
  /** In person, hybrid or online. A hybrid site is physical and also teaches online. */
  delivery: SiteDelivery;
  organizationSlug: string | null;
  siteSlug: string | null;
  address: Record<string, unknown> | null;
  /** Where the site receives mail; null means mail goes to the physical address. */
  mailingAddress: Record<string, unknown> | null;
  /** In-person spaces that are not retired; while any remain, the site stays in person. */
  inPersonSpaces: number;
  details: {
    description: string | null;
    communityServed: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
    websiteUrl: string | null;
  };
};

export type SiteDelivery = 'in_person' | 'hybrid' | 'online';

export interface PostalAddress {
  line1: string;
  line2?: string;
  city: string;
  region?: string;
  postalCode?: string;
  country: string;
}

/** The setup details Launch Studio's form sections and site settings save. */
export interface SetupDetailsChange {
  id: string;
  expected: {
    siteId: string;
    organizationId: string;
    profileRevision: string | null;
    status: string;
  };
  delivery: SiteDelivery;
  /** Required in person and hybrid; optional online, where it is not a learning location. */
  address: PostalAddress | null;
  /** Required online; in person and hybrid, null means the physical address. */
  mailingAddress: PostalAddress | null;
  description: string | null;
  communityServed: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  websiteUrl: string | null;
}

export function updateSiteSetupDetails(
  sql: Sql,
  sessionId: string,
  digest: string,
  organizationId: string,
  siteId: string,
  body: SetupDetailsChange,
) {
  return sql.query<{ profile: SiteProfile }>(
    'SELECT becomuna_auth.update_site_setup_details($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) AS profile',
    [
      ...sessionArgs(sessionId, digest),
      organizationId,
      siteId,
      body.id,
      body.expected,
      body.delivery,
      body.address,
      body.mailingAddress,
      body.description,
      body.communityServed,
      body.contactEmail,
      body.contactPhone,
      body.websiteUrl,
    ],
  );
}

export function getSiteProfile(
  sql: Sql,
  organizationId: string,
  siteId: string,
) {
  return sql.query<{ profile: SiteProfile }>(
    'SELECT becomuna_auth.get_site_profile_settings($1,$2) AS profile',
    [organizationId, siteId],
  );
}

export function updateSiteProfile(
  sql: Sql,
  sessionId: string,
  digest: string,
  organizationId: string,
  siteId: string,
  body: ProfileChange,
) {
  return sql.query<{ profile: SiteProfile }>(
    'SELECT becomuna_auth.update_site_profile_settings($1,$2,$3,$4,$5,$6,$7,$8) AS profile',
    [
      ...sessionArgs(sessionId, digest),
      organizationId,
      siteId,
      body.id,
      body.expected,
      body.name,
      body.timezone,
    ],
  );
}

export function listPendingRoles(
  sql: Sql,
  sessionId: string,
  digest: string,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    assignment_id: string;
    role_code: string;
    role_name: string;
    organization_id: string;
    organization_name: string;
    scope_kind: string;
    scope_id: string;
  }>(
    'SELECT assignment_id,role_code,role_name,organization_id,organization_name,scope_kind,scope_id FROM becomuna_auth.list_my_pending_role_assignments($1,$2,$3,$4)',
    [...sessionArgs(sessionId, digest), limit, after],
  );
}

export interface OrganizationEventRow extends QueryResultRow {
  event_id: string;
  calendar_event_id: string;
  operation_id: string;
  organization_id: string;
  calendar_id: string;
  purpose: 'recruitment' | 'community' | 'organization';
  visibility: 'public' | 'members' | 'invited';
  publication_state: 'draft' | 'published';
  event_state: 'scheduled' | 'cancelled' | 'completed';
  title: string;
  description: string | null;
  starts_at: Date;
  ends_at: Date;
  timezone: string;
  site_id: string | null;
  space_id: string | null;
  reservation_id: string | null;
  organizer_person_id: string | null;
  revision: number;
  created_at: Date;
}

export interface OrganizationEventInput {
  sessionId: string;
  digest: string;
  operationId: string;
  eventId: string;
  purpose: string;
  visibility: string;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  timezone: string;
  siteId: string | null;
  spaceId: string | null;
}

export function createOrganizationEvent(
  sql: Sql,
  input: OrganizationEventInput,
) {
  return sql.query<OrganizationEventRow>(
    'SELECT * FROM becomuna_auth.create_organization_event($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.operationId,
      input.eventId,
      input.purpose,
      input.visibility,
      input.title,
      input.description,
      input.startsAt,
      input.endsAt,
      input.timezone,
      input.siteId,
      input.spaceId,
    ],
  );
}

export function reviseOrganizationEvent(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    eventId: string;
    expectedRevision: number;
    title: string;
    description: string | null;
    visibility: string;
  },
) {
  return sql.query<OrganizationEventRow>(
    'SELECT * FROM becomuna_auth.revise_organization_event($1,$2,$3,$4,$5,$6,$7)',
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.eventId,
      input.expectedRevision,
      input.title,
      input.description,
      input.visibility,
    ],
  );
}

export function rescheduleOrganizationEvent(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    eventId: string;
    expectedStart: string;
    expectedEnd: string;
    startsAt: string;
    endsAt: string;
    spaceId: string | null;
  },
) {
  return sql.query<OrganizationEventRow>(
    'SELECT * FROM becomuna_auth.reschedule_organization_event($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.eventId,
      input.expectedStart,
      input.expectedEnd,
      input.startsAt,
      input.endsAt,
      input.spaceId,
    ],
  );
}

export function publishOrganizationEvent(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    eventId: string;
    expectedRevision: number;
  },
) {
  return sql.query<OrganizationEventRow>(
    'SELECT * FROM becomuna_auth.publish_organization_event($1,$2,$3,$4)',
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.eventId,
      input.expectedRevision,
    ],
  );
}

export function cancelOrganizationEvent(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    eventId: string;
    expectedRevision: number;
  },
) {
  return sql.query<OrganizationEventRow>(
    'SELECT * FROM becomuna_auth.cancel_organization_event($1,$2,$3,$4)',
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.eventId,
      input.expectedRevision,
    ],
  );
}

export interface OrganizationEventRoomRow {
  space_id: string;
  space_name: string;
  space_kind: string;
  capacity: number | null;
  site_id: string;
  site_name: string;
  available: boolean;
}

export function listOrganizationEventRooms(
  sql: Sql,
  input: {
    operationId: string;
    startsAt: string;
    endsAt: string;
    eventId: string | null;
  },
) {
  return sql.query<OrganizationEventRoomRow>(
    `SELECT space_id, space_name, space_kind, capacity, site_id, site_name, available
     FROM becomuna_auth.organization_event_rooms($1,$2,$3,$4)`,
    [input.operationId, input.startsAt, input.endsAt, input.eventId],
  );
}

export function listOrganizationEvents(
  sql: Sql,
  operationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<OrganizationEventRow>(
    'SELECT * FROM becomuna_auth.list_organization_events($1,$2,$3)',
    [operationId, limit, after],
  );
}

export function getOrganizationEvent(sql: Sql, eventId: string) {
  return sql.query<OrganizationEventRow>(
    'SELECT * FROM becomuna_auth.get_organization_event($1)',
    [eventId],
  );
}

export interface OrganizationEventInviteeRow extends QueryResultRow {
  participant_id: string;
  person_id: string;
  display_name: string;
  response_state: 'invited' | 'accepted' | 'declined' | 'tentative' | null;
  responded_at: Date | null;
}

const inviteeColumns =
  'participant_id, person_id, display_name, response_state, responded_at';

export interface OrganizationEventRegistrationRow extends QueryResultRow {
  event_id: string;
  state: 'none' | 'registered' | 'cancelled';
  registered_at: Date | null;
  can_register: boolean;
}

export function getMyOrganizationEventRegistration(sql: Sql, eventId: string) {
  return sql.query<OrganizationEventRegistrationRow>(
    'SELECT * FROM becomuna_auth.my_organization_event_registration($1)',
    [eventId],
  );
}

export function changeMyOrganizationEventRegistration(
  sql: Sql,
  action: 'register' | 'cancel',
  input: { sessionId: string; digest: string; eventId: string },
) {
  const command =
    action === 'register'
      ? 'register_organization_event'
      : 'cancel_organization_event_registration';
  return sql.query<OrganizationEventRegistrationRow>(
    `SELECT * FROM becomuna_auth.${command}($1,$2,$3)`,
    [...sessionArgs(input.sessionId, input.digest), input.eventId],
  );
}

export function listOrganizationEventRegistrations(sql: Sql, eventId: string) {
  return sql.query<OrganizationEventInviteeRow>(
    `SELECT ${inviteeColumns} FROM becomuna_auth.organization_event_registrations($1)`,
    [eventId],
  );
}

export function listOrganizationEventInvitees(sql: Sql, eventId: string) {
  return sql.query<OrganizationEventInviteeRow>(
    `SELECT ${inviteeColumns} FROM becomuna_auth.organization_event_invitees($1)`,
    [eventId],
  );
}

export function changeOrganizationEventInvitee(
  sql: Sql,
  action: 'invite' | 'remove',
  input: {
    sessionId: string;
    digest: string;
    eventId: string;
    personId: string;
  },
) {
  const command =
    action === 'invite'
      ? 'invite_organization_event_person'
      : 'remove_organization_event_invitee';
  return sql.query<OrganizationEventInviteeRow>(
    `SELECT ${inviteeColumns} FROM becomuna_auth.${command}($1,$2,$3,$4)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.eventId,
      input.personId,
    ],
  );
}

export function signOutOrganizationPerson(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    personId: string;
  },
) {
  return sql.query<{ revoked: number }>(
    'SELECT becomuna_auth.sign_out_organization_person($1,$2,$3,$4) AS revoked',
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.personId,
    ],
  );
}

export function searchOrganizationEventInvitees(
  sql: Sql,
  operationId: string,
  query: string,
  limit: number,
) {
  return sql.query<{ person_id: string; display_name: string }>(
    'SELECT person_id, display_name FROM becomuna_auth.organization_event_invitee_search($1,$2,$3)',
    [operationId, query, limit],
  );
}

export interface OrganizationEventMeetingHostRow {
  person_id: string;
  display_name: string;
  assigned: boolean;
}

/** The event's meeting host, for its organizers; no row otherwise. */
export function organizationEventMeetingHost(sql: Sql, eventId: string) {
  return sql.query<OrganizationEventMeetingHostRow>(
    'SELECT * FROM becomuna_auth.organization_event_meeting_host_of($1)',
    [eventId],
  );
}

/** An organizer assigns the event's meeting host. */
export function setOrganizationEventMeetingHost(
  sql: Sql,
  command: { sessionId: string; digest: string },
  eventId: string,
  personId: string,
) {
  return sql.query<OrganizationEventMeetingHostRow>(
    'SELECT * FROM becomuna_auth.set_organization_event_meeting_host($1,$2,$3,$4)',
    [command.sessionId, command.digest, eventId, personId],
  );
}

export function organizationSessionPolicy(sql: Sql, organizationId: string) {
  return sql.query<{ idle_timeout_minutes: number; updated_at: Date }>(
    'SELECT idle_timeout_minutes, updated_at FROM becomuna_auth.organization_session_policy($1)',
    [organizationId],
  );
}

export interface OrganizationStructureRow {
  multiple_sites: boolean;
  multiple_operations: boolean;
  site_count: number;
  operation_count: number;
  only_site_id: string | null;
  only_operation_id: string | null;
  answered_at: Date | null;
}

/** Whether the organization uses several sites or operations. */
export function organizationStructure(sql: Sql, organizationId: string) {
  return sql.query<OrganizationStructureRow>(
    'SELECT * FROM becomuna_auth.organization_structure($1)',
    [organizationId],
  );
}

export function setOrganizationStructure(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    multipleSites: boolean;
    multipleOperations: boolean;
  },
) {
  return sql.query(
    'SELECT becomuna_auth.set_organization_structure($1,$2,$3,$4,$5)',
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.multipleSites,
      input.multipleOperations,
    ],
  );
}

export function setOrganizationSessionPolicy(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    idleTimeoutMinutes: number | null;
  },
) {
  return sql.query<{ idle_timeout_minutes: number | null }>(
    'SELECT becomuna_auth.set_organization_session_policy($1,$2,$3,$4) AS idle_timeout_minutes',
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.idleTimeoutMinutes,
    ],
  );
}

export interface CalendarSeriesRow {
  series_id: string;
  frequency: 'daily' | 'weekly' | 'monthly';
  interval_count: number;
  occurrence_count: number;
  sequence: number;
  scheduled_following: number;
}

export function createOrganizationEventSeries(
  sql: Sql,
  input: OrganizationEventInput & {
    seriesId: string;
    frequency: 'daily' | 'weekly' | 'monthly';
    interval: number;
    count: number;
  },
) {
  return sql.query<{
    series_id: string;
    sequence: number;
    event_id: string;
    starts_at: Date;
    ends_at: Date;
  }>(
    `SELECT series_id, sequence, event_id, starts_at, ends_at
     FROM becomuna_auth.create_organization_event_series(
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.operationId,
      input.seriesId,
      input.purpose,
      input.visibility,
      input.title,
      input.description,
      input.startsAt,
      input.endsAt,
      input.timezone,
      input.siteId,
      input.spaceId,
      input.frequency,
      input.interval,
      input.count,
    ],
  );
}

export function organizationEventSeries(sql: Sql, eventId: string) {
  return sql.query<CalendarSeriesRow>(
    `SELECT series_id, frequency, interval_count, occurrence_count, sequence,
       scheduled_following
     FROM becomuna_auth.organization_event_series_of($1)`,
    [eventId],
  );
}

export function cancelOrganizationEventSeriesFrom(
  sql: Sql,
  input: { sessionId: string; digest: string; eventId: string },
) {
  return sql.query<{ cancelled: number }>(
    `SELECT becomuna_auth.cancel_organization_event_series_from($1,$2,$3)
       AS cancelled`,
    [...sessionArgs(input.sessionId, input.digest), input.eventId],
  );
}

export function changeOrganizationEventSeriesFrom(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    eventId: string;
    title: string;
    description: string | null;
    startsAt: string;
    endsAt: string;
  },
) {
  return sql.query<{ changed: number }>(
    `SELECT becomuna_auth.change_calendar_series_from(
       $1,$2,$3,true,$4,$5,$6,$7) AS changed`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.eventId,
      input.title,
      input.description,
      input.startsAt,
      input.endsAt,
    ],
  );
}

export interface OrganizationSecurityEventRow {
  id: string;
  action: string;
  occurred_at: Date;
  actor_person_id: string | null;
  actor_name: string | null;
  subject_person_id: string | null;
  subject_name: string | null;
  revoked_count: number | null;
  idle_timeout_minutes: number | null;
}

export function listOrganizationSecurityEvents(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    before: string | null;
    limit: number;
  },
) {
  return sql.query<OrganizationSecurityEventRow>(
    'SELECT id, action, occurred_at, actor_person_id, actor_name, subject_person_id, subject_name, revoked_count, idle_timeout_minutes FROM becomuna_auth.list_organization_security_events($1,$2,$3,$4,$5)',
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.before,
      input.limit,
    ],
  );
}

export function establishOwnSite(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    operationId: string;
    siteId: string;
    siteName: string;
    organizationName: string | null;
    timezone: string;
    siteKind: string;
  },
) {
  return sql.query<{
    organization_id: string;
    operation_id: string;
    site_id: string;
    site_name: string;
    organization_name: string;
  }>(
    `SELECT organization_id, operation_id, site_id, site_name, organization_name
     FROM becomuna_auth.establish_own_site($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.operationId,
      input.siteId,
      input.siteName,
      input.organizationName,
      input.timezone,
      input.siteKind,
    ],
  );
}

export type PeopleViewRow = PersonDirectoryRow & {
  tags: { id: string; label: string; audience: 'staff' | 'admin' }[];
  favorite: boolean;
};

/** The people directory narrowed by a tag, one of the reader's lists or their favorites. */
export function peopleView(
  sql: Sql,
  organizationId: string,
  limit: number,
  after: string | null,
  filters: {
    roleCode: string | null;
    name: string | null;
    siteId: string | null;
    state: 'active' | 'pending' | 'former' | null;
    tagId: string | null;
    listId: string | null;
    favorites: boolean;
  },
) {
  return sql.query<PeopleViewRow>(
    `SELECT person_id, given_name, family_name, preferred_name, roles, tags, favorite, enrollment_state
     FROM becomuna_auth.organization_people_view($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      organizationId,
      limit,
      after,
      filters.roleCode,
      filters.name,
      filters.siteId,
      filters.state,
      filters.tagId,
      filters.listId,
      filters.favorites,
    ],
  );
}

export type PeopleFacetRow = {
  facet: 'all' | 'state' | 'role' | 'favorites';
  key: string;
  person_count: string;
};

export function peopleFacets(sql: Sql, organizationId: string) {
  return sql.query<PeopleFacetRow>(
    `SELECT facet, key, person_count
     FROM becomuna_auth.organization_people_facets($1)`,
    [organizationId],
  );
}

export type TagCatalogRow = {
  id: string;
  label: string;
  audience: 'staff' | 'admin';
  archived_at: Date | null;
  person_count: string;
};

export function tagCatalog(
  sql: Sql,
  organizationId: string,
  includeArchived: boolean,
) {
  return sql.query<TagCatalogRow>(
    `SELECT id, label, audience, archived_at, person_count
     FROM becomuna_auth.list_tag_catalog($1, $2)`,
    [organizationId, includeArchived],
  );
}

export function updateTag(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    tagId: string;
    label: string;
    audience: 'staff' | 'admin';
    archived: boolean;
  },
) {
  return sql.query<{
    id: string;
    label: string;
    audience: 'staff' | 'admin';
    archived_at: Date | null;
  }>(
    `SELECT id, label, audience, archived_at
     FROM becomuna_auth.update_tag($1, $2, $3, $4, $5, $6, $7)`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.tagId,
      input.label,
      input.audience,
      input.archived,
    ],
  );
}

export function setPersonTag(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    personId: string;
    tagId: string;
    tagged: boolean;
  },
) {
  return sql.query<{ tagged: boolean }>(
    `SELECT becomuna_auth.set_person_tag($1, $2, $3, $4, $5, $6) AS tagged`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.personId,
      input.tagId,
      input.tagged,
    ],
  );
}

export function setPersonFavorite(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    personId: string;
    favorite: boolean;
  },
) {
  return sql.query<{ favorite: boolean }>(
    `SELECT becomuna_auth.set_person_favorite($1, $2, $3, $4, $5) AS favorite`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.personId,
      input.favorite,
    ],
  );
}

export type PersonListRow = {
  id: string;
  name: string;
  created_at: Date;
  member_count: string;
};

export function personLists(sql: Sql, organizationId: string) {
  return sql.query<PersonListRow>(
    `SELECT id, name, created_at, member_count
     FROM becomuna_auth.list_person_lists($1)`,
    [organizationId],
  );
}

export function savePersonList(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    listId: string;
    name: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.save_person_list($1, $2, $3, $4, $5) AS id`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.listId,
      input.name,
    ],
  );
}

export function archivePersonList(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    listId: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.archive_person_list($1, $2, $3, $4) AS id`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.listId,
    ],
  );
}

export function setPersonListMember(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    listId: string;
    personId: string;
    member: boolean;
  },
) {
  return sql.query<{ member: boolean }>(
    `SELECT becomuna_auth.set_person_list_member($1, $2, $3, $4, $5, $6) AS member`,
    [
      ...sessionArgs(input.sessionId, input.digest),
      input.organizationId,
      input.listId,
      input.personId,
      input.member,
    ],
  );
}

export type ComplianceStatus = 'valid' | 'expiring' | 'expired';

export interface ComplianceDocument {
  id: string;
  documentType: string;
  title: string;
  issuer: string | null;
  referenceNumber: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  remindDays: number;
  notes: string | null;
  revision: number;
  status: ComplianceStatus;
  daysUntilExpiry: number | null;
  updatedAt: string;
  file: ComplianceDocumentFile | null;
}

export interface ComplianceDocumentFile {
  uploadId: string;
  name: string;
  contentType: string;
  size: number;
}

export interface ComplianceDocumentType {
  key: string;
  label: string;
  group: string;
  physicalOnly: boolean;
  recommended: boolean;
  expires: boolean;
}

export interface SiteComplianceDocuments {
  siteId: string;
  organizationId: string;
  delivery: SiteDelivery;
  today: string;
  types: ComplianceDocumentType[];
  documents: ComplianceDocument[];
  missing: string[];
  summary: {
    valid: number;
    expiring: number;
    expired: number;
    missing: number;
  };
}

export interface ComplianceDocumentChange {
  expectedRevision: number;
  documentType: string;
  title: string;
  issuer: string | null;
  referenceNumber: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  remindDays: number;
  notes: string | null;
  /** A finished upload to attach; null keeps the copy the document has. */
  fileUploadId: string | null;
}

export function listSiteComplianceDocuments(
  sql: Sql,
  organizationId: string,
  siteId: string,
) {
  return sql.query<{ register: SiteComplianceDocuments }>(
    'SELECT becomuna_auth.list_site_compliance_documents($1,$2) AS register',
    [organizationId, siteId],
  );
}

export function recordSiteComplianceDocument(
  sql: Sql,
  sessionId: string,
  digest: string,
  organizationId: string,
  siteId: string,
  documentId: string,
  body: ComplianceDocumentChange,
) {
  return sql.query<{ document: ComplianceDocument }>(
    'SELECT becomuna_auth.record_site_compliance_document($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) AS document',
    [
      ...sessionArgs(sessionId, digest),
      organizationId,
      siteId,
      documentId,
      body.expectedRevision,
      body.documentType,
      body.title,
      body.issuer,
      body.referenceNumber,
      body.issuedOn,
      body.expiresOn,
      body.remindDays,
      body.notes,
      body.fileUploadId,
    ],
  );
}

export function archiveSiteComplianceDocument(
  sql: Sql,
  sessionId: string,
  digest: string,
  organizationId: string,
  siteId: string,
  documentId: string,
  expectedRevision: number,
) {
  return sql.query(
    'SELECT becomuna_auth.archive_site_compliance_document($1,$2,$3,$4,$5,$6)',
    [
      ...sessionArgs(sessionId, digest),
      organizationId,
      siteId,
      documentId,
      expectedRevision,
    ],
  );
}
