import { decodeUuidPathParam, type PersonalCalendarEvent } from '@becomuna/sdk';

export function calendarEventPath(event: PersonalCalendarEvent): string {
  return '/calendar/' + event.source + '/' + encodeURIComponent(event.id);
}

export function findCalendarEvent(
  items: readonly PersonalCalendarEvent[],
  source: string | undefined,
  eventId: string | undefined,
): PersonalCalendarEvent | undefined {
  const id = eventId ? decodeUuidPathParam(eventId) : null;
  return id
    ? items.find(
        (item) => item.source === source && item.id.toLowerCase() === id,
      )
    : undefined;
}

export function calendarEventDestination(event: PersonalCalendarEvent): {
  href: string;
  label: string;
} {
  if (event.source === 'facilitation') {
    return { href: '/sessions/' + event.id, label: 'Open session' };
  }
  if (event.source === 'conference') {
    return { href: '/conferences', label: 'Open conferences' };
  }
  if (event.source === 'closure') {
    return { href: '/school-calendar', label: 'Open school calendar' };
  }
  if (event.source === 'due') {
    return { href: '/learning/assignments', label: 'Open assignments' };
  }
  if (event.classId) {
    return { href: '/classes/' + event.classId, label: 'Open Class' };
  }
  return event.source === 'learning'
    ? { href: '/learning', label: 'Open My Learning' }
    : { href: '/', label: 'Open teaching workspace' };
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
    recordHref: calendarEventPath(event),
    activity: workspaceActivity[event.source],
    ...(event.state === 'scheduled'
      ? {}
      : { status: event.state.replaceAll('_', ' ') }),
  } as const;
}
