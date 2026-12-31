import { clockAt, sameClock, timeZoneLabel } from './calendar-time.js';
import { formatDateTime, formatTime } from './format.js';

/**
 * The span of an event that runs past the day it starts: the last day it covers
 * and a time label naming both dates. Undefined for an event within one day.
 * An event that ends at midnight ends on the day before.
 */
export function multiDaySpan(
  startsAt: string,
  endsAt: string,
  timeZone?: string,
): { endDate: string; timeLabel: string } | undefined {
  const end = Date.parse(endsAt);
  if (!(end > Date.parse(startsAt))) return undefined;
  const endDate = clockAt(new Date(end - 1), timeZone).date;
  if (endDate <= clockAt(startsAt, timeZone).date) return undefined;
  const zone = timeZone ? { timeZone } : {};
  return {
    endDate,
    timeLabel: `${formatDateTime(startsAt, zone)} – ${formatDateTime(endsAt, zone)}`,
  };
}

/**
 * The time where an event is, when its clock is not the reader's: "10:00 AM –
 * 11:00 AM Denver time". Undefined when both clocks agree.
 */
export function timeThere(
  startsAt: string,
  endsAt: string,
  timeZone: string | null | undefined,
): string | undefined {
  if (!timeZone || sameClock(startsAt, timeZone)) return undefined;
  const there = clockAt(startsAt, timeZone).date;
  const label =
    there === clockAt(startsAt).date
      ? formatTime(startsAt, { timeZone })
      : formatDateTime(startsAt, { timeZone });
  return `${label}${endsAt > startsAt ? ` – ${formatTime(endsAt, { timeZone })}` : ''} ${timeZoneLabel(timeZone)}`;
}

/** Where a calendar shows an occurrence: the reader's day, clock and grid place. */
export function scheduledTimes(
  startsAt: string,
  endsAt: string,
  kind: 'timed' | 'due' | 'all-day',
  timeZone?: string | null,
): {
  date: string;
  timeLabel: string;
  endDate?: string;
  startMinute?: number;
  endMinute?: number;
  there?: string;
} {
  const start = clockAt(startsAt);
  if (kind === 'all-day') return { date: start.date, timeLabel: 'All day' };
  const there = timeThere(startsAt, endsAt, timeZone);
  const elsewhere = there ? { there } : {};
  if (kind === 'due')
    return {
      date: start.date,
      timeLabel: `Due ${formatTime(startsAt)}`,
      ...elsewhere,
    };
  const end = clockAt(endsAt);
  return {
    date: start.date,
    timeLabel: `${formatTime(startsAt)} – ${formatTime(endsAt)}`,
    ...(multiDaySpan(startsAt, endsAt) ?? {}),
    // Occurrences within one day take their place on the hour grid.
    ...(start.date === end.date && end.minute > start.minute
      ? { startMinute: start.minute, endMinute: end.minute }
      : {}),
    ...elsewhere,
  };
}
