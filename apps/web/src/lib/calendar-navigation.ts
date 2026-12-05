import {
  decodeUuidPathParam,
  type PersonalCalendarEvent,
} from '@becomuna/sdk';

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
  if (event.classId) {
    return { href: '/classes/' + event.classId, label: 'Open Class' };
  }
  return event.source === 'learning'
    ? { href: '/learning', label: 'Open My Learning' }
    : { href: '/', label: 'Open teaching workspace' };
}
