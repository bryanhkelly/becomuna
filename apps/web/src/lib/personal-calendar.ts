import { formatMonth } from './format.js';
import { recordLink, recordPath } from './record-routes.js';
import { multiDaySpan } from './calendar-span.js';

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

export function personalCalendarMonth(year: number, month: number) {
  const start = new Date(year, month, 1);
  const end = new Date(year, month + 1, 1);
  return {
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    label: formatMonth(start),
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

/** Value for a `datetime-local` control, in the viewer's local time. */
export function localDateTimeInput(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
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
  const start = new Date(value);
  if (
    !Number.isFinite(start.getTime()) ||
    localDateTimeInput(start.toISOString()) !== value
  )
    return undefined;
  return {
    start: value,
    end: localDateTimeInput(
      new Date(start.getTime() + 60 * 60_000).toISOString(),
    ),
  };
}

/** Field messages for a local start and end. A new start must still be ahead. */
export function calendarTimeErrors(
  start: unknown,
  end: unknown,
  previousStart?: string,
): { start?: string; end?: string } {
  const startText = typeof start === 'string' ? start : '';
  const endText = typeof end === 'string' ? end : '';
  const from = new Date(startText).getTime();
  const until = new Date(endText).getTime();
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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  let minute = 9 * 60;
  if (date === localDateKey(now)) {
    const current = now.getHours() * 60 + now.getMinutes();
    if (current >= minute) minute = Math.ceil((current + 1) / 60) * 60;
  } else if (date < localDateKey(now)) {
    return undefined;
  }
  if (minute >= 24 * 60) return undefined;
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date}T${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
}

/** Instant from a `datetime-local` control value, read in the viewer's local time. */
export function localDateTimeInstant(value: unknown): string {
  const date = new Date(typeof value === 'string' ? value : '');
  if (!Number.isFinite(date.getTime())) {
    throw new Error('Choose a valid date and time.');
  }
  return date.toISOString();
}

const pad2 = (part: number) => String(part).padStart(2, '0');

/** Viewer-local calendar date key, `YYYY-MM-DD`. */
export function localDateKey(value: Date): string {
  return `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())}`;
}

/** Month cells in calendar order, Sunday first, with leading and trailing blanks. */
export function monthCalendarGrid(
  year: number,
  month: number,
  locale?: string,
) {
  const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const labelFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'full' });
  const weekdays = Array.from({ length: 7 }, (_, index) =>
    weekdayFormat.format(new Date(2024, 0, 7 + index)),
  );
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const today = localDateKey(new Date());
  const cells: ({
    date: string;
    label: string;
    shortLabel: string;
    today?: boolean;
  } | null)[] = Array.from({ length: first.getDay() }, () => null);
  for (let day = 1; day <= days; day += 1) {
    const date = new Date(year, month, day);
    const key = localDateKey(date);
    cells.push({
      date: key,
      label: labelFormat.format(date),
      shortLabel: String(day),
      ...(key === today ? { today: true } : {}),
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

/** An account calendar occurrence as a Brentwood schedule entry, in viewer-local time. */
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
  /** Becomuna-hosted video the person may join (0171). */
  onlineMeeting?: 'event' | 'appointment' | 'study_group' | null;
}) {
  const start = new Date(item.startsAt);
  const end = new Date(item.endsAt);
  const time = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  const sameDay = localDateKey(start) === localDateKey(end);
  const destination = accountCalendarDestination(item);
  return {
    id: item.id,
    date: localDateKey(start),
    title: item.title,
    timeLabel:
      item.source === 'due' || (item.source === 'family' && end <= start)
        ? `Due ${time.format(start)}`
        : item.source === 'closure'
          ? 'All day'
          : `${time.format(start)} – ${time.format(end)}`,
    ...(item.source === 'due' ||
    item.source === 'closure' ||
    item.source === 'family'
      ? {}
      : (multiDaySpan(item.startsAt, item.endsAt) ?? {})),
    sourceLabel: accountCalendarSourceLabel(item.source),
    ...(item.organizationName ? { description: item.organizationName } : {}),
    record: {
      kind: sourceKind[item.source],
      id: item.id,
      occurrenceId: item.id,
    },
    ...(destination ? { recordHref: destination.href } : {}),
    activity: sourceActivity[item.source],
    ...(sameDay && end > start
      ? {
          startMinute: start.getHours() * 60 + start.getMinutes(),
          endMinute: end.getHours() * 60 + end.getMinutes(),
        }
      : {}),
    ...(item.state === 'cancelled'
      ? { status: 'Cancelled' }
      : item.onlineMeeting
        ? { status: 'Online video' }
        : {}),
  };
}

/** Local date from a `YYYY-MM-DD` key; today when the key is malformed. */
export function dateFromKey(key: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  return match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date();
}

/** The Sunday-first week containing a date: range, label and day headings. */
export function personalCalendarWeek(date: Date, locale?: string) {
  const start = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - date.getDay(),
  );
  const end = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate() + 7,
  );
  const labelFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'full' });
  const shortFormat = new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
  });
  const range = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const today = localDateKey(new Date());
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate() + index,
    );
    const key = localDateKey(day);
    return {
      date: key,
      label: labelFormat.format(day),
      shortLabel: shortFormat.format(day),
      ...(key === today ? { today: true } : {}),
    };
  });
  const last = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1);
  return {
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    label: `Week of ${range.format(start)} – ${range.format(last)}`,
    days,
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
export function editedInstant(value: string, original: string): string;
export function editedInstant(
  value: string,
  original: string | null,
): string | null;
export function editedInstant(
  value: string,
  original: string | null,
): string | null {
  if (original !== null && value === localDateTimeInput(original))
    return original;
  return value ? localDateTimeInstant(value) : null;
}
