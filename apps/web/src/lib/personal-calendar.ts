import {
  addDays,
  clockAt,
  dateTimeInput,
  dayLabel,
  dayRange,
  daysBetween,
  isDay,
  momentOfInput,
  monthStart,
  today,
  weekStart,
  weekdayOf,
} from './calendar-time.js';
import { scheduledTimes } from './calendar-span.js';
import { recordLink, recordPath } from './record-routes.js';

export type AccountCalendarSource =
  | 'learning'
  | 'teaching'
  | 'event'
  | 'conference'
  | 'supervision'
  | 'personal'
  | 'closure'
  | 'due'
  | 'family';

export function accountCalendarSourceLabel(
  source: AccountCalendarSource,
): string {
  if (source === 'learning') return 'Class session';
  if (source === 'teaching') return 'Teaching';
  if (source === 'event') return 'Community event';
  if (source === 'conference') return 'Conference';
  if (source === 'supervision') return 'Supervision duty';
  if (source === 'closure') return 'No classes';
  if (source === 'due') return 'Due date';
  if (source === 'family') return 'Family';
  return 'Personal appointment';
}

/** The record an account calendar occurrence opens, when it has one. */
export function accountCalendarDestination(item: {
  source: AccountCalendarSource;
  id: string;
  sourceId?: string | null;
  startsAt?: string;
  participantId?: string | null;
}): { href: string; label: string } | undefined {
  if (item.source === 'learning') {
    return { href: '/me/settings/activity', label: 'My activity' };
  }
  if (item.source === 'teaching') {
    return item.sourceId
      ? {
          href: recordPath({
            kind: 'class',
            classId: item.sourceId,
            view: { as: 'teaching' },
          }),
          label: 'Open class',
        }
      : { href: '/teaching', label: 'Teaching' };
  }
  if (item.source === 'conference') {
    return item.startsAt
      ? recordLink(
          {
            kind: 'conference-at',
            startsAt: item.startsAt,
            ...(item.sourceId ? { seriesId: item.sourceId } : {}),
          },
          'Open conference',
        )
      : { href: '/conferences', label: 'Conferences' };
  }
  if (item.source === 'supervision') {
    return { href: '/teaching', label: 'Supervision duties' };
  }
  if (item.source === 'due') {
    return item.sourceId
      ? recordLink(
          {
            kind: 'assignment',
            classId: item.sourceId,
            assignmentId: item.id,
          },
          'Open assignment',
        )
      : { href: '/learning/assignments', label: 'Assignments' };
  }
  if (item.source === 'family') {
    return { href: '/family', label: 'Family' };
  }
  // Days with no classes and registered community events have no record of
  // their own: the calendar shows them in full.
  if (item.source === 'closure') return undefined;
  if (item.source === 'event' && !item.participantId) return undefined;
  // An event the person was invited to opens like an appointment, where they
  // can answer the invitation.
  return {
    href: recordPath({ kind: 'personal-event', eventId: item.id }),
    label: item.source === 'event' ? 'Open event' : 'Open appointment',
  };
}

/** The month containing a day, in the reader's time zone. */
export function personalCalendarMonth(day: string) {
  const first = monthStart(day);
  return {
    ...dayRange(first, daysBetween(first, monthStart(first, 1))),
    label: dayLabel(first, { month: 'long', year: 'numeric' }),
  };
}

export function orderPersonalCalendar<
  T extends { id: string; startsAt: string },
>(items: readonly T[]): T[] {
  return [...items].sort(
    (a, b) =>
      Date.parse(a.startsAt) - Date.parse(b.startsAt) ||
      a.id.localeCompare(b.id),
  );
}

/**
 * Value for a `datetime-local` control: the reader's time, or the time where
 * the event is when its zone is given.
 */
export function localDateTimeInput(value: string, timeZone?: string): string {
  return dateTimeInput(value, timeZone);
}

/**
 * Start and end of a new appointment from a `?start=` value: a local
 * `YYYY-MM-DDTHH:MM`, ending an hour later. Undefined for anything else.
 */
export function appointmentSlot(
  value: string | null,
): { start: string; end: string } | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))
    return undefined;
  const start = momentOfInput(value);
  if (!start || localDateTimeInput(start.toISOString()) !== value)
    return undefined;
  return {
    start: value,
    end: localDateTimeInput(
      new Date(start.getTime() + 60 * 60_000).toISOString(),
    ),
  };
}

/**
 * A new appointment that was proposed elsewhere, opened in the form to change.
 * It travels in the history state, so its title is not in the address.
 */
export interface ProposedAppointment {
  /** The id it is saved under, so that it is added only once. */
  eventId: string;
  title: string;
  /** Local `YYYY-MM-DDTHH:MM`, as `start` in the address. */
  end: string;
}

export function proposedAppointment(
  state: unknown,
): ProposedAppointment | undefined {
  const given = (state as { appointment?: Partial<ProposedAppointment> } | null)
    ?.appointment;
  return typeof given?.eventId === 'string' &&
    typeof given.title === 'string' &&
    typeof given.end === 'string'
    ? { eventId: given.eventId, title: given.title, end: given.end }
    : undefined;
}

/**
 * An appointment already on the calendar to open in its form, with a new time
 * when one was proposed. It travels in the history state.
 */
export interface ProposedChange {
  eventId: string;
  /** Local `YYYY-MM-DDTHH:MM`. */
  to?: { start: string; end: string };
}

export function proposedChange(state: unknown): ProposedChange | undefined {
  const given = (state as { change?: Partial<ProposedChange> } | null)?.change;
  if (typeof given?.eventId !== 'string') return undefined;
  const { eventId, to } = given;
  return typeof to?.start === 'string' && typeof to.end === 'string'
    ? { eventId, to: { start: to.start, end: to.end } }
    : { eventId };
}

/**
 * Field messages for a start and end. A new start must still be ahead. A field
 * that checks only the start leaves out the end and reads only `start`.
 */
export function calendarTimeErrors(
  start: unknown,
  end?: unknown,
  previousStart?: string,
  timeZone?: string,
): { start?: string; end?: string } {
  const startText = typeof start === 'string' ? start : '';
  const endText = typeof end === 'string' ? end : '';
  const from = momentOfInput(startText, timeZone)?.getTime() ?? NaN;
  const until = momentOfInput(endText, timeZone)?.getTime() ?? NaN;
  const errors: { start?: string; end?: string } = {};
  if (!startText || !Number.isFinite(from))
    errors.start = 'Choose a date and start time.';
  else if (
    (previousStart === undefined || previousStart !== startText) &&
    from <= Date.now()
  )
    errors.start = 'Choose a start that is still ahead.';
  if (!endText || !Number.isFinite(until) || until <= from)
    errors.end = 'Choose an end after the start.';
  return errors;
}

/** A start on `date` at 9:00, or the next whole hour when 9:00 today has passed. */
export function defaultAppointmentStart(
  date: string,
  now = new Date(),
): string | undefined {
  if (!isDay(date)) return undefined;
  const clock = clockAt(now);
  let minute = 9 * 60;
  if (date === clock.date) {
    if (clock.minute >= minute)
      minute = Math.ceil((clock.minute + 1) / 60) * 60;
  } else if (date < clock.date) {
    return undefined;
  }
  if (minute >= 24 * 60) return undefined;
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date}T${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
}

/**
 * Instant from a `datetime-local` control value: the reader's time, or the
 * time where the event is when its zone is given.
 */
export function localDateTimeInstant(
  value: unknown,
  timeZone?: string,
): string {
  const moment = momentOfInput(value, timeZone);
  if (!moment) throw new Error('Choose a valid date and time.');
  return moment.toISOString();
}

/** Month cells in calendar order, Sunday first, with leading and trailing blanks. */
export function monthCalendarGrid(day: string, locale?: string) {
  const first = monthStart(day);
  const days = daysBetween(first, monthStart(first, 1));
  const now = today();
  const weekdays = Array.from({ length: 7 }, (_, index) =>
    dayLabel(addDays(weekStart(first), index), { weekday: 'short' }, locale),
  );
  const cells: ({
    date: string;
    label: string;
    shortLabel: string;
    today?: boolean;
  } | null)[] = Array.from({ length: weekdayOf(first) }, () => null);
  for (let index = 0; index < days; index += 1) {
    const date = addDays(first, index);
    cells.push({
      date,
      label: dayLabel(date, { dateStyle: 'full' }, locale),
      shortLabel: String(index + 1),
      ...(date === now ? { today: true } : {}),
    });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return { weekdays, cells };
}

const sourceActivity = {
  learning: 'class-session',
  teaching: 'class-session',
  event: 'community-event',
  conference: 'conference',
  supervision: 'appointment',
  personal: 'appointment',
  closure: 'observance',
  due: 'assignment',
  family: 'class-session',
} as const;

const sourceKind = {
  learning: 'session',
  teaching: 'session',
  event: 'event',
  conference: 'conference',
  supervision: 'event',
  personal: 'appointment',
  closure: 'observance',
  due: 'assignment',
  family: 'session',
} as const;

/**
 * An account calendar occurrence as a Brentwood schedule entry, on the
 * reader's day and clock. An event elsewhere also says the time there.
 */
export function accountCalendarEntry(item: {
  id: string;
  title: string;
  source: AccountCalendarSource;
  state: string;
  startsAt: string;
  endsAt: string;
  organizationName?: string | null;
  sourceId?: string | null;
  participantId?: string | null;
  /** The event's own time zone. */
  timezone?: string | null;
  /** Becomuna-hosted video the person may join (0171). */
  onlineMeeting?: 'event' | 'appointment' | 'study_group' | null;
}) {
  const due =
    item.source === 'due' ||
    (item.source === 'family' && item.endsAt <= item.startsAt);
  const { there, ...times } = scheduledTimes(
    item.startsAt,
    item.endsAt,
    item.source === 'closure' ? 'all-day' : due ? 'due' : 'timed',
    item.timezone,
  );
  const description = [item.organizationName, there]
    .filter(Boolean)
    .join(' · ');
  const destination = accountCalendarDestination(item);
  return {
    id: item.id,
    title: item.title,
    ...times,
    sourceLabel: accountCalendarSourceLabel(item.source),
    ...(description ? { description } : {}),
    record: {
      kind: sourceKind[item.source],
      id: item.id,
      occurrenceId: item.id,
    },
    ...(destination ? { recordHref: destination.href } : {}),
    activity: sourceActivity[item.source],
    ...(item.state === 'cancelled'
      ? { status: 'Cancelled' }
      : item.onlineMeeting
        ? { status: 'Online video' }
        : {}),
  };
}

/** The Sunday-first week containing a day: range, label and day headings. */
export function personalCalendarWeek(day: string, locale?: string) {
  const first = weekStart(day);
  const now = today();
  const short = { month: 'short', day: 'numeric', year: 'numeric' } as const;
  return {
    ...dayRange(first, 7),
    label: `Week of ${dayLabel(first, short, locale)} – ${dayLabel(addDays(first, 6), short, locale)}`,
    days: Array.from({ length: 7 }, (_, index) => {
      const date = addDays(first, index);
      return {
        date,
        label: dayLabel(date, { dateStyle: 'full' }, locale),
        shortLabel: dayLabel(
          date,
          { weekday: 'short', day: 'numeric' },
          locale,
        ),
        ...(date === now ? { today: true } : {}),
      };
    }),
  };
}

export const appointmentRelationKinds = {
  organization: 'Organization',
  program: 'Program',
  class: 'Class',
} as const;

/** What an appointment is about. It gives nobody access to the appointment. */
export interface AppointmentRelation {
  kind: keyof typeof appointmentRelationKinds;
  id: string;
  label: string;
}

/** Names the kind too: a class and its program often share a title. */
export function appointmentRelationLabel(relation: AppointmentRelation) {
  return `${appointmentRelationKinds[relation.kind]}: ${relation.label}`;
}

/**
 * The instant of an edited date field. A field shows whole minutes, so one that
 * was not touched keeps the instant it came from.
 */
export function editedInstant(
  value: string,
  original: string,
  timeZone?: string,
): string;
export function editedInstant(
  value: string,
  original: string | null,
  timeZone?: string,
): string | null;
export function editedInstant(
  value: string,
  original: string | null,
  timeZone?: string,
): string | null {
  if (original !== null && value === localDateTimeInput(original, timeZone))
    return original;
  return value ? localDateTimeInstant(value, timeZone) : null;
}
