import type { paths } from '@becomuna/sdk';
import { formText } from './operation-draft.js';

type Check = paths['/api/v1/classes/{classId}/date-checks']['post'];
export type ClassDate =
  Check['responses'][200]['content']['application/json']['items'][number];
export type DateRequest = NonNullable<
  Check['requestBody']
>['content']['application/json'];
export type DateSetup =
  paths['/api/v1/classes/{classId}/date-setup']['get']['responses'][200]['content']['application/json'];
export type UpcomingSession = DateSetup['upcoming'][number];

export const weekdayOptions = [
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
  { value: 7, label: 'Sunday' },
] as const;

const problems: Record<NonNullable<ClassDate['problem']>, string> = {
  class_closed: 'This class does not take sessions.',
  outside_class: 'Outside the dates of the class.',
  already_scheduled: 'The class already has a session then.',
  no_teacher:
    'No teacher is assigned to the class then. Add one under Assign instructional staff on this page.',
  no_such_time: 'The clocks change, and this time does not exist that day.',
  in_the_past: 'This time has passed.',
  staff_not_assigned: 'The teacher of this session is not assigned then.',
  room_taken: 'The room is taken.',
  room_too_small: 'The room is too small for the class.',
};
export const problemText = (item: ClassDate) =>
  item.problem ? problems[item.problem] : undefined;

export const placeText = (place: 'in_person' | 'online' | null) =>
  place === 'in_person'
    ? 'In person'
    : place === 'online'
      ? 'Online'
      : undefined;

/** One time of class each week, as it is typed. */
export interface WeeklyTime {
  weekday: number;
  startTime: string;
  endTime: string;
  place: string;
}
export const weeklyTimes = (value: unknown): WeeklyTime[] =>
  Array.isArray(value) ? (value as WeeklyTime[]) : [];

/** What keeps the weekly times from being used, in words. */
export function weeklyTimesProblem(
  value: unknown,
  needsEnd: boolean,
): string | undefined {
  const times = weeklyTimes(value);
  if (!times.length) return 'Add a day of the week.';
  if (times.some((time) => !time.startTime))
    return 'Give each day a time to start.';
  if (needsEnd && times.some((time) => !time.endTime))
    return 'Give each day a time to end.';
  if (times.some((time) => time.endTime && time.endTime <= time.startTime))
    return 'Each day has to end after it starts.';
  const overlap = times.some((time, place) =>
    times.some(
      (other, index) =>
        index !== place &&
        other.weekday === time.weekday &&
        other.startTime >= time.startTime &&
        (other.startTime === time.startTime || other.startTime < time.endTime),
    ),
  );
  return overlap ? 'Two times on the same day overlap.' : undefined;
}

const slotsOf = (value: unknown): DateRequest['slots'] =>
  weeklyTimes(value).map((time) => ({
    weekday: time.weekday,
    startTime: time.startTime.slice(0, 5),
    ...(time.endTime ? { endTime: time.endTime.slice(0, 5) } : {}),
    ...(time.place ? { place: time.place as 'in_person' | 'online' } : {}),
  }));

/** The value of the plan field when a class follows no plan. */
export const NO_PLAN = 'none';
const planOf = (value: unknown) => {
  const plan = formText(value);
  return plan && plan !== NO_PLAN ? plan : undefined;
};

/** The dates a set-up form describes, once it is complete enough to look up. */
export function setupRequest(
  values: Readonly<Record<string, unknown>>,
  timezone: string,
  term?: { startsOn: string; endsOn: string },
): DateRequest | undefined {
  const planKey = planOf(values['planKey']);
  const firstDate = formText(values['firstDate']);
  const until = formText(values['lastDate']);
  const lastDate =
    term && (!until || until > term.endsOn) ? term.endsOn : until;
  const sessions = Number(formText(values['sessions']));
  const spaceId = formText(values['spaceId']);
  if (
    !firstDate ||
    weeklyTimesProblem(values['times'], !planKey) ||
    (lastDate && lastDate < firstDate) ||
    (term && firstDate < term.startsOn) ||
    (!planKey && !lastDate && !sessions)
  )
    return undefined;
  return {
    slots: slotsOf(values['times']),
    firstDate,
    timezone,
    ...(lastDate ? { lastDate } : {}),
    ...(sessions >= 1 ? { sessions } : {}),
    ...(planKey ? { planKey } : {}),
    ...(spaceId ? { spaceId } : {}),
  };
}

/** The new dates of sessions that move, once the form is complete enough. */
export function moveRequest(
  values: Readonly<Record<string, unknown>>,
  timezone: string,
): DateRequest | undefined {
  const sessionIds = chosenIds(values['sessionIds']);
  const firstDate = formText(values['firstDate']);
  return sessionIds.length &&
    firstDate &&
    !weeklyTimesProblem(values['times'], false)
    ? { slots: slotsOf(values['times']), firstDate, timezone, sessionIds }
    : undefined;
}

export const chosenIds = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((id): id is string => typeof id === 'string')
    : [];

export const dateKey = (item: Pick<ClassDate, 'date' | 'startTime'>) =>
  `${item.date} ${item.startTime}`;

/** Dates somebody left out, and closed days somebody put back. */
export function dateChoices(choices: unknown) {
  const entries = Object.entries(
    typeof choices === 'object' && choices !== null
      ? (choices as Record<string, unknown>)
      : {},
  ).sort(([a], [b]) => a.localeCompare(b));
  const named = (chosen: boolean) =>
    entries
      .filter(([, value]) => value === chosen)
      .map(([key]) => ({ date: key.slice(0, 10), startTime: key.slice(11) }));
  return { skipDates: named(false), includeDates: named(true) };
}

export const isClosed = (item: ClassDate) =>
  item.clashes.some((clash) => clash.kind === 'closure');

/** The clashes that were on screen for the dates that are asked for. */
export const acceptedClashes = (items: readonly ClassDate[]) => [
  ...new Set(
    items
      .filter((item) => item.chosen)
      .flatMap((item) => item.clashes.map((clash) => clash.key)),
  ),
];

const count = (amount: number, one: string, many = `${one}s`) =>
  `${amount} ${amount === 1 ? one : many}`;

/** What will happen, above the list of dates. */
export function datesSummary(
  items: readonly ClassDate[],
  wanted: { planned?: number; moving?: number },
): string {
  if (!items.length) return 'No date falls on those days.';
  const chosen = items.filter((item) => item.chosen).length;
  if (wanted.moving !== undefined)
    return chosen < wanted.moving
      ? `Only ${chosen} of ${count(wanted.moving, 'session')} can move. Choose another day or time.`
      : `${count(chosen, 'session')} will move.`;
  const left = (wanted.planned ?? 0) - chosen;
  return `${count(chosen, 'date')} will get a session.${
    left > 0
      ? ` ${count(left, 'planned session')} will still have no date.`
      : ''
  }`;
}
export { count as countOf };
