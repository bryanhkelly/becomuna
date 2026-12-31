import { decodeUuidPathParam, type PersonalCalendarEvent } from '@becomuna/sdk';
import { multiDaySpan } from './calendar-span.js';
import { recordLink, type RecordLink } from './record-routes.js';

/**
 * Calendar entry ids are `source:id`, with `@date` added when one record
 * appears on several days. The entry's address is the calendar with it open.
 */
export function calendarEntryPath(entryId: string): string {
  const [key = ''] = entryId.split('@');
  const split = key.indexOf(':');
  return (
    '/calendar/' +
    encodeURIComponent(key.slice(0, split)) +
    '/' +
    encodeURIComponent(key.slice(split + 1))
  );
}

/** The entry key an entry address names, or undefined for a malformed id. */
export function calendarEntryKey(
  source: string | undefined,
  eventId: string | undefined,
): string | undefined {
  const id = eventId ? decodeUuidPathParam(eventId) : null;
  return source && id ? `${source}:${id}` : undefined;
}

/** Sources under which the calendar lists the same organization event. */
const sameOrganizationEvent = new Set(['organization', 'event']);

/** The entry an address opens; a record on several days opens on the chosen day. */
export function findCalendarEntry<T extends { id: string; date: string }>(
  entries: readonly T[],
  key: string | undefined,
  date: string,
): T | undefined {
  if (!key) return undefined;
  const base = (entry: T) => entry.id.toLowerCase().split('@')[0] ?? '';
  let matches = entries.filter((entry) => base(entry) === key);
  // An organization event is listed by the organization's read and by the
  // workspace feed; the calendar keeps one copy, so either address opens it.
  const [source, id] = key.split(':');
  if (!matches.length && source && sameOrganizationEvent.has(source))
    matches = entries.filter((entry) =>
      [...sameOrganizationEvent].some(
        (other) => base(entry) === `${other}:${id}`,
      ),
    );
  return matches.find((entry) => entry.date === date) ?? matches[0];
}

/** The record a workspace calendar occurrence opens, when it has one. */
export function calendarEventDestination(
  event: PersonalCalendarEvent,
): { href: string; label: string } | undefined {
  if (event.source === 'facilitation') {
    return recordLink(
      { kind: 'session', occurrenceId: event.id },
      'Open session',
    );
  }
  if (event.source === 'conference') {
    return recordLink(
      { kind: 'conference', conferenceId: event.id },
      'Open conference',
    );
  }
  // Days with no classes have no record of their own.
  if (event.source === 'closure') return undefined;
  if (event.source === 'due') {
    return event.classId
      ? recordLink(
          {
            kind: 'assignment',
            classId: event.classId,
            assignmentId: event.id,
          },
          'Open assignment',
        )
      : { href: '/learning/assignments', label: 'Open assignments' };
  }
  if (event.classId) {
    return recordLink({ kind: 'class', classId: event.classId }, 'Open class');
  }
  return event.source === 'learning'
    ? { href: '/learning', label: 'Open My Learning' }
    : { href: '/', label: 'Open teaching workspace' };
}

/**
 * The rest of a class session's work, so nobody leaves the calendar for the
 * menu: its materials, assignments, messages, attendance and people. Moving a
 * session belongs to those who run the class's administration page.
 */
export function calendarRelatedLinks(
  event: PersonalCalendarEvent,
  { administers = false }: { administers?: boolean } = {},
): RecordLink[] {
  const { classId, source } = event;
  if (!classId) return [];
  const as =
    source === 'learning'
      ? 'learner'
      : source === 'teaching' || source === 'facilitation'
        ? 'teaching'
        : undefined;
  if (!as) return [];
  const tab = (name: string, label: string) =>
    recordLink({ kind: 'class', classId, view: { as, tab: name } }, label);
  const messages = {
    href: `/messages?classId=${encodeURIComponent(classId)}`,
    label: 'Class messages',
  };
  return as === 'learner'
    ? [
        tab('curriculum', 'Class materials'),
        tab('assignments', 'Assignments'),
        messages,
        { href: '/learning/attendance', label: 'My attendance' },
      ]
    : [
        tab('roster', 'Learners'),
        tab('curriculum', 'Class materials'),
        tab('assignments', 'Assignments'),
        messages,
        ...(administers
          ? [recordLink({ kind: 'class', classId }, 'Move or cancel a session')]
          : []),
      ];
}

const workspaceActivity = {
  learning: 'class-session',
  teaching: 'class-session',
  facilitation: 'class-session',
  supervision: 'class-session',
  conference: 'conference',
  closure: 'observance',
  due: 'assignment',
} as const;

/** A workspace calendar occurrence as a Brentwood schedule entry, in viewer-local time. */
export function workspaceCalendarEntry(
  event: PersonalCalendarEvent,
  sourceLabel: string,
) {
  const start = new Date(event.startsAt);
  const end = new Date(event.endsAt);
  const time = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  const pad = (part: number) => String(part).padStart(2, '0');
  const destination = calendarEventDestination(event);
  return {
    id: `${event.source}:${event.id}`,
    date: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
    title: event.title,
    timeLabel:
      event.source === 'due'
        ? `Due ${time.format(start)}`
        : event.source === 'closure'
          ? 'All day'
          : `${time.format(start)} – ${time.format(end)}`,
    ...(event.source === 'due' || event.source === 'closure'
      ? {}
      : (multiDaySpan(event.startsAt, event.endsAt) ?? {})),
    sourceLabel,
    record: {
      kind:
        event.source === 'conference'
          ? 'conference'
          : event.source === 'closure'
            ? 'observance'
            : event.source === 'due'
              ? 'assignment'
              : 'session',
      id: event.id,
      occurrenceId: event.id,
    },
    ...(destination ? { recordHref: destination.href } : {}),
    // Same-day timed occurrences take their place on the week and day hour grid.
    ...(event.source !== 'due' &&
    event.source !== 'closure' &&
    start.toDateString() === end.toDateString() &&
    end > start
      ? {
          startMinute: start.getHours() * 60 + start.getMinutes(),
          endMinute: end.getHours() * 60 + end.getMinutes(),
        }
      : {}),
    activity: workspaceActivity[event.source],
    ...(event.state === 'scheduled'
      ? {}
      : { status: event.state.replaceAll('_', ' ') }),
  } as const;
}
