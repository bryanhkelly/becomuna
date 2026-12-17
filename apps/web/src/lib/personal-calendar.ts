import { formatMonth } from './format.js';

export type AccountCalendarSource = 'learning' | 'event' | 'personal';

export function accountCalendarSourceLabel(
  source: AccountCalendarSource,
): string {
  if (source === 'learning') return 'Class session';
  if (source === 'event') return 'Community event';
  return 'Personal appointment';
}

export function accountCalendarDestination(item: {
  source: AccountCalendarSource;
  id: string;
}): { href: string; label: string } {
  if (item.source === 'learning') {
    return { href: '/me/activity', label: 'My Activity' };
  }
  if (item.source === 'event') {
    return { href: '/me/events', label: 'My Events' };
  }
  return {
    href: `/me/calendar/events/${encodeURIComponent(item.id)}`,
    label: 'Open appointment',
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

/** Instant from a `datetime-local` control value, read in the viewer's local time. */
export function localDateTimeInstant(value: unknown): string {
  const date = new Date(typeof value === 'string' ? value : '');
  if (!Number.isFinite(date.getTime())) {
    throw new Error('Choose a valid date and time.');
  }
  return date.toISOString();
}
