import type { StatusTone } from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { formatTime } from './format.js';

type Json<T extends { content: { 'application/json': unknown } }> =
  T['content']['application/json'];
type Students = paths['/api/v1/school-office/students']['get'];
export type OfficeStudent = Json<Students['responses'][200]>['items'][number];
export type OfficeView = NonNullable<
  NonNullable<Students['parameters']['query']>['view']
>;
export type OfficeCard = Json<
  paths['/api/v1/school-office/students/{enrollmentId}']['get']['responses'][200]
>;
export type EmergencyContact = OfficeCard['emergencyContacts'][number];
export type OfficeSibling = OfficeCard['siblings'][number];
export type DeskNote = NonNullable<
  Json<
    paths['/api/v1/operations/{operationId}/sites/{siteId}/session-attendance']['get']['responses'][200]
  >['items'][number]['desk']
>;
type EntryBody = Json<
  NonNullable<paths['/api/v1/school-office/entries']['post']['requestBody']>
>;
type ContactBody = Json<
  NonNullable<
    paths['/api/v1/school-office/absence-contacts']['post']['requestBody']
  >
>;
export type OfficeReason = EntryBody['reason'];
export type ContactMethod = ContactBody['method'];
export type ContactOutcome = ContactBody['outcome'];
export type OfficeTask = 'arrival' | 'departure' | 'call';

export const officeViews: readonly { value: OfficeView; label: string }[] = [
  { value: 'follow_up', label: 'To call' },
  { value: 'away', label: 'Away' },
  { value: 'here', label: 'Here' },
  { value: 'left', label: 'Left early' },
  { value: 'all', label: 'Everyone' },
];

export const officeStatus: Record<
  OfficeStudent['status'],
  { label: string; tone: StatusTone }
> = {
  here: { label: 'Here', tone: 'success' },
  left: { label: 'Left early', tone: 'info' },
  absent: { label: 'Absent', tone: 'attention' },
  excused: { label: 'Excused', tone: 'neutral' },
  reported: { label: 'Reported absent', tone: 'neutral' },
  missing: { label: 'Not seen yet', tone: 'attention' },
  not_started: { label: 'Not started', tone: 'neutral' },
  not_expected: { label: 'Not expected', tone: 'neutral' },
};

export const officeReasons: Record<OfficeReason, string> = {
  appointment: 'Medical or other appointment',
  illness: 'Illness',
  family: 'Family reason',
  transport: 'Transport or traffic',
  school_activity: 'School activity',
  none_given: 'No reason given',
  other: 'Something else',
};

export const contactMethods: Record<ContactMethod, string> = {
  phone: 'Phone',
  email: 'Email',
  in_person: 'In person',
};

export const contactOutcomes: Record<ContactOutcome, string> = {
  reached: 'Reached them',
  left_message: 'Left a message',
  no_answer: 'No answer',
  wrong_details: 'Wrong number or address',
};

export function options<T extends string>(labels: Record<T, string>) {
  return Object.entries<string>(labels).map(([value, label]) => ({
    value,
    label,
  }));
}

/** What the office most likely needs to do next for this student. */
export function likelyTask(
  student: Pick<OfficeStudent, 'status' | 'needsFollowUp'>,
): OfficeTask {
  if (student.status === 'here') return 'departure';
  return student.needsFollowUp ? 'call' : 'arrival';
}

/** The wall clock at the school, as `YYYY-MM-DD` and `HH:MM`. */
export function schoolClock(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? '';
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    time: `${part('hour')}:${part('minute')}`,
  };
}

/** The instant a clock at the school showed this time, wherever the browser is. */
export function schoolInstant(
  date: string,
  time: string,
  timeZone: string,
): string | null {
  const wanted = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(wanted)) return null;
  let at = wanted;
  // The second pass settles a day on which the clocks change.
  for (let pass = 0; pass < 2; pass += 1) {
    const shown = schoolClock(new Date(at), timeZone);
    at += wanted - Date.parse(`${shown.date}T${shown.time}:00Z`);
  }
  return new Date(at).toISOString();
}

/** What the front desk recorded about a student during one class. */
export function deskNote(desk: DeskNote, timeZone?: string): string {
  const at = (value: string) => formatTime(value, timeZone ? { timeZone } : {});
  const what =
    desk.kind === 'arrival'
      ? `Signed in at ${at(desk.at)}`
      : desk.backAt
        ? `Signed out at ${at(desk.at)}, back at ${at(desk.backAt)}`
        : `Signed out at ${at(desk.at)}`;
  return `${what}, ${desk.excused ? 'excused' : 'not excused'}`;
}

/** Siblings the desk can sign in or out along with this student. */
export function siblingsFor(
  kind: 'arrival' | 'departure',
  siblings: readonly OfficeSibling[],
): OfficeSibling[] {
  return siblings.filter((sibling) =>
    kind === 'departure'
      ? sibling.status === 'here' && sibling.release.length > 0
      : sibling.status !== 'here' && sibling.status !== 'left',
  );
}

/** The same collector's permission for a sibling, if the guardian gave it. */
export function siblingAuthorization(
  sibling: OfficeSibling,
  authorizationId: string,
): string | undefined {
  return sibling.release.find(
    (item) => item.authorizationId === authorizationId,
  )?.siblingAuthorizationId;
}

export function phoneProblem(value: string): string | undefined {
  return /^\+?[0-9() .x-]{7,30}$/.test(value.trim())
    ? undefined
    : 'Enter a phone number, such as 555 010 0100.';
}

/** The list with one item moved a place towards the front. */
export function moveEarlier(ids: readonly string[], index: number): string[] {
  const next = [...ids];
  const [moved] = next.splice(index, 1);
  if (moved !== undefined) next.splice(Math.max(0, index - 1), 0, moved);
  return next;
}
