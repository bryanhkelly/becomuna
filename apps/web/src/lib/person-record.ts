import type { paths } from '@becomuna/sdk';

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
  return `/organizations/${encodeURIComponent(organizationId)}/people/${encodeURIComponent(personId)}`;
}

export function personName(person: {
  givenName: string;
  familyName: string;
  preferredName?: string | null;
}) {
  const given = person.preferredName?.trim() || person.givenName;
  return `${given} ${person.familyName}`.trim();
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
  'access' | 'teaching' | 'learning' | 'relationships' | 'activity';

/**
 * Which sections of the record apply. A section appears when the person holds
 * the role that makes it relevant or already has records in it, so a teacher
 * who is also a learner sees both, and nothing is shown that cannot apply.
 */
export function personRecordTabs(record: PersonRecord): PersonRecordTab[] {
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
    record.academicRecords.length
  )
    tabs.push('learning');
  tabs.push('relationships', 'activity');
  return tabs;
}

/** One line describing the person's current roles, without repeating a role. */
export function personRoleSummary(record: PersonRecord) {
  const names = [
    ...new Set(
      record.roles
        .filter(current)
        .map((role) => readableCode(role.roleCode).toLowerCase()),
    ),
  ];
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
  return { label: 'No current role', tone: 'neutral' };
}

/** Classes the person currently teaches or learns in, newest schedule first. */
export function currentClassCount(
  items: readonly { classState: string; validTo?: string | null }[],
) {
  const now = Date.now();
  return items.filter(
    (item) =>
      item.classState !== 'cancelled' &&
      (!item.validTo || Date.parse(item.validTo) > now),
  ).length;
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
