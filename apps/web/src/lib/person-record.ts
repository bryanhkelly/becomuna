import type { paths } from '@becomuna/sdk';
import { recordPath } from './record-routes.js';

/** The organization person record exactly as the canonical API returns it. */
export type PersonRecord =
  paths['/api/v1/organizations/{organizationId}/people/{personId}']['get']['responses'][200]['content']['application/json'];
export type PersonRole = PersonRecord['roles'][number];
export type PersonAuthority = PersonRecord['guardians'][number];
export type PersonClassStaff = PersonRecord['classStaff'][number];
export type PersonClassEnrollment = PersonRecord['classEnrollments'][number];

export type StatusTone =
  'neutral' | 'info' | 'attention' | 'success' | 'danger';

export function personRecordHref(organizationId: string, personId: string) {
  return recordPath({ kind: 'person', organizationId, personId });
}

export function personName(person: {
  givenName: string;
  familyName: string;
  preferredName?: string | null;
}) {
  const given = person.preferredName?.trim() || person.givenName;
  return `${given} ${person.familyName}`.trim();
}

/**
 * Where a person's name leads: their record when the viewer can open it,
 * otherwise People, which everyone has, opened at that person. Undefined when
 * neither would show them, so the name stays text.
 */
export function personHref(input: {
  personId: string;
  recordOrganizationId: string | undefined;
  inMyPeople: boolean;
}): string | undefined {
  if (input.recordOrganizationId)
    return personRecordHref(input.recordOrganizationId, input.personId);
  return input.inMyPeople
    ? `/people?person=${encodeURIComponent(input.personId)}`
    : undefined;
}

/** The person's directory name when known, otherwise their identifier. */
export function personLabel(
  names: ReadonlyMap<string, string>,
  personId: string,
): string {
  return names.get(personId) || personId;
}

export function readableCode(value: string) {
  const text = value.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const stateTones: Record<string, StatusTone> = {
  active: 'success',
  pending: 'attention',
  inactive: 'neutral',
  revoked: 'neutral',
  disabled: 'danger',
  completed: 'success',
  withdrawn: 'neutral',
  transferred: 'neutral',
  cancelled: 'neutral',
};

export function stateTone(state: string | null | undefined): StatusTone {
  return (state && stateTones[state]) || 'info';
}

/** Roles that make a person part of teaching, learning or family work. */
const teachingRoles = new Set(['teacher', 'room_facilitator']);

function current(role: PersonRole) {
  return role.state === 'active' || role.state === 'pending';
}

export type PersonRecordTab =
  | 'access'
  | 'teaching'
  | 'learning'
  | 'support'
  | 'documents'
  | 'schedule'
  | 'relationships'
  | 'activity';

/**
 * Which sections of the record apply. A section appears when the person holds
 * the role that makes it relevant or already has records in it, so a teacher
 * who is also a learner sees both, and nothing is shown that cannot apply.
 */
export function personRecordTabs(
  record: PersonRecord,
  options: { support?: boolean; details?: PersonDetails | undefined } = {},
): PersonRecordTab[] {
  const roles = record.roles.filter(current).map((role) => role.roleCode);
  const tabs: PersonRecordTab[] = ['access'];
  if (
    roles.some((role) => teachingRoles.has(role)) ||
    record.classStaff.length ||
    record.operationStaff.length
  )
    tabs.push('teaching');
  if (
    roles.includes('learner') ||
    record.programEnrollments.length ||
    record.classEnrollments.length ||
    record.academicRecords.length ||
    options.details?.admissions?.length ||
    options.details?.credentials?.length
  )
    tabs.push('learning');
  if (options.support && tabs.includes('learning')) tabs.push('support');
  tabs.push('documents', 'schedule', 'relationships', 'activity');
  return tabs;
}

/**
 * Whether the person learns here. Enrollment affiliates a learner with the
 * organization, whether or not they also hold a role.
 */
export function enrollmentState(
  record: Pick<PersonRecord, 'programEnrollments'>,
  now = Date.now(),
): 'enrolled' | 'former' | null {
  if (!record.programEnrollments.length) return null;
  return record.programEnrollments.some(
    (item) =>
      (item.state === 'active' || item.state === 'pending') &&
      (!item.endsAt || Date.parse(item.endsAt) > now),
  )
    ? 'enrolled'
    : 'former';
}

/** Enrolled now, or holding a current or invited learner role. */
export function learnsHere(
  record: Pick<PersonRecord, 'programEnrollments' | 'roles'>,
) {
  return (
    enrollmentState(record) === 'enrolled' ||
    record.roles.some(
      (role) =>
        role.roleCode === 'learner' &&
        (role.state === 'active' || role.state === 'pending'),
    )
  );
}

/** One line describing the person's current roles, without repeating a role. */
export function personRoleSummary(record: PersonRecord) {
  const enrolled = enrollmentState(record);
  const names = [
    ...new Set([
      ...record.roles
        .filter(current)
        .map((role) => readableCode(role.roleCode).toLowerCase()),
      ...(enrolled === 'enrolled' ? ['learner'] : []),
    ]),
  ];
  if (!names.length && enrolled === 'former') return 'Former learner';
  if (!names.length) return 'No current role in this organization';
  const label = names.join(', ');
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function personStatus(record: PersonRecord): {
  label: string;
  tone: StatusTone;
} {
  if (record.status !== 'active')
    return { label: readableCode(record.status), tone: 'neutral' };
  if (record.account?.status === 'disabled')
    return { label: 'Access disabled', tone: 'danger' };
  if (record.roles.some((role) => role.state === 'active'))
    return { label: 'Active', tone: 'success' };
  if (record.roles.some((role) => role.state === 'pending'))
    return { label: 'Invited', tone: 'attention' };
  const enrolled = enrollmentState(record);
  if (enrolled)
    return enrolled === 'enrolled'
      ? { label: 'Enrolled', tone: 'success' }
      : { label: 'Former learner', tone: 'neutral' };
  return { label: 'No current role', tone: 'neutral' };
}

/**
 * How a directory row shows that someone learns here. A learner role already
 * says so, and a past enrollment matters only when nothing current remains.
 */
export function enrollmentRole(person: {
  enrollmentState: 'enrolled' | 'former' | null;
  roles: readonly { roleCode: string }[];
}): { id: string; role: string; state?: string } | null {
  if (person.enrollmentState === 'enrolled')
    return person.roles.some((role) => role.roleCode === 'learner')
      ? null
      : { id: 'enrollment', role: 'Learner' };
  return person.enrollmentState === 'former' && !person.roles.length
    ? { id: 'enrollment', role: 'Learner', state: 'former' }
    : null;
}

export type StaffAssignmentPhase = 'upcoming' | 'current' | 'ended' | 'unknown';

/** The half-open validity interval on a persisted staff assignment. */
export function staffAssignmentPhase(
  item: { validFrom: string; validTo: string | null },
  now = Date.now(),
): StaffAssignmentPhase {
  const from = Date.parse(item.validFrom);
  const to = item.validTo === null ? Infinity : Date.parse(item.validTo);
  if (!Number.isFinite(from) || Number.isNaN(to) || to <= from)
    return 'unknown';
  if (to <= now) return 'ended';
  return from > now ? 'upcoming' : 'current';
}

/** Match the canonical teaching-load read: distinct planned/active Classes
 * covered by a current assignment, regardless of how many roles the person holds.
 */
export function currentClassCount(
  items: readonly Pick<
    PersonClassStaff,
    'classId' | 'classState' | 'validFrom' | 'validTo'
  >[],
  now = Date.now(),
) {
  return new Set(
    items
      .filter(
        (item) =>
          (item.classState === 'planned' || item.classState === 'active') &&
          staffAssignmentPhase(item, now) === 'current',
      )
      .map((item) => item.classId),
  ).size;
}

const authorityLabels: Record<string, string> = {
  enrollment: 'Enrollment',
  attendance: 'Attendance',
  learning: 'Learning progress',
  instruction: 'Instruction and coursework',
  gradebook: 'Grades',
  academic_records: 'Report cards and academic records',
  credentials: 'Credentials',
  conference: 'Conferences',
  support: 'Learning support',
  health: 'Health',
  purchase: 'Purchases',
  custody: 'Custody',
};

/** The areas a guardian authority covers, in plain language. */
export function authorityAreas(scope: Record<string, unknown>) {
  const areas = Object.entries(scope)
    .filter(([, granted]) => granted === true)
    .map(([key]) => authorityLabels[key] ?? readableCode(key));
  return areas.length ? areas.join(', ') : 'No areas';
}

/** The record's deeper sections. A null section is one the viewer may not read. */
export type PersonDetails =
  paths['/api/v1/organizations/{organizationId}/people/{personId}/details']['get']['responses'][200]['content']['application/json'];
export type PersonScheduleEntry =
  paths['/api/v1/organizations/{organizationId}/people/{personId}/schedule']['get']['responses'][200]['content']['application/json']['items'][number];
export type PersonQualification = NonNullable<
  PersonDetails['qualifications']
>[number];
export type PersonAuditEvent = NonNullable<PersonDetails['audit']>[number];

const auditPhrases: Record<string, string> = {
  person_operation_profile_created: 'Program profile created',
  person_operation_profile_updated: 'Program profile corrected',
  role_assignment_end_set: 'Role end date changed',
  person_offboarded: 'Offboarded from the organization',
  professional_qualification_recorded: 'Professional record added',
  professional_qualification_verified: 'Professional record verified',
  professional_qualification_revoked: 'Professional record revoked',
  room_supervision_approved: 'Approved to supervise rooms',
  room_supervision_withdrawn: 'Room supervision approval withdrawn',
};

/** A plain-language line for one audited change. */
export function auditSummary(event: PersonAuditEvent) {
  const what = auditPhrases[event.action] ?? readableCode(event.action);
  return event.actorName ? `${what} by ${event.actorName}` : what;
}

export type PersonTimelineEntry = {
  key: string;
  occurredAt: string;
  summary: string;
  audited: boolean;
};

/**
 * Record history and audited changes in one newest-first timeline. Audit
 * entries say who made each change; record entries say when it took effect.
 */
export function personTimeline(
  activity: PersonRecord['activity'],
  audit: readonly PersonAuditEvent[] | null | undefined,
): PersonTimelineEntry[] {
  return [
    ...activity.map((event) => ({
      key: `record:${event.kind}:${event.recordId}:${event.occurredAt}`,
      occurredAt: event.occurredAt,
      summary: event.summary,
      audited: false,
    })),
    ...(audit ?? []).map((event) => ({
      key: `audit:${event.auditId}`,
      occurredAt: event.occurredAt,
      summary: auditSummary(event),
      audited: true,
    })),
  ].sort(
    (a, b) =>
      Date.parse(b.occurredAt) - Date.parse(a.occurredAt) ||
      a.key.localeCompare(b.key),
  );
}

/**
 * Guardian features apply unless the recorded birth date shows an adult.
 * With no birth date recorded the record cannot tell, so they stay available.
 */
export function guardianFeaturesApply(details: PersonDetails | undefined) {
  return details?.adult !== true;
}

/** Days until an instant, rounded down; negative once it has passed. */
export function daysUntil(value: string, now = Date.now()) {
  return Math.floor((Date.parse(value) - now) / 86_400_000);
}

function csvCell(value: string) {
  // A leading formula character would run as a formula in a spreadsheet.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** RFC 4180 text for a header row and data rows, safe to open in a spreadsheet. */
export function toCsv(rows: readonly (readonly string[])[]) {
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
