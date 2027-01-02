import { viewerTimeZone } from './format.js';

/**
 * Days, ranges and clock times, always in a named time zone.
 *
 * A calendar day is a `YYYY-MM-DD` key and a clock time is `HH:MM`; neither is
 * a JavaScript `Date`, whose own day belongs to the machine. Every function
 * takes the zone that decides the answer: the reader's own by default, or the
 * zone of the institution, site or event the day belongs to. See "Time zones"
 * in docs/product/SCHEDULING-AND-CALENDAR.md.
 */

const dayMs = 24 * 60 * 60_000;
const dateKeyPattern = /^\d{4}-\d{2}-\d{2}$/;
const formatters = new Map<string, Intl.DateTimeFormat>();

function clockFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatters.get(timeZone);
  if (cached) return cached;
  let created: Intl.DateTimeFormat;
  const parts = {
    calendar: 'gregory',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  } as const;
  try {
    created = new Intl.DateTimeFormat('en-US', { ...parts, timeZone });
  } catch {
    // A zone this browser does not know is shown as UTC, never as its own.
    created = new Intl.DateTimeFormat('en-US', { ...parts, timeZone: 'UTC' });
  }
  formatters.set(timeZone, created);
  return created;
}

/** The time zone's clock at a moment: its day, its time and minutes past midnight. */
export function clockAt(at: Date | string, timeZone = viewerTimeZone()) {
  const parts = clockFormatter(timeZone).formatToParts(new Date(at));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? '';
  return {
    date: `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`,
    time: `${part('hour')}:${part('minute')}`,
    minute: Number(part('hour')) * 60 + Number(part('minute')),
  };
}

/** The calendar day a moment falls on. */
export function dayOf(at: Date | string, timeZone?: string): string {
  return clockAt(at, timeZone).date;
}

/** Today, where the zone is. */
export function today(timeZone?: string, now = new Date()): string {
  return dayOf(now, timeZone);
}

/** The day that has begun everywhere. Where no institution is known, someone
 * reaches an age on it, as the server decides too. */
export function dayEverywhere(now = new Date()): string {
  return today('Etc/GMT+12', now);
}

/** Whether the text names a day that exists. */
export function isDay(value: string): boolean {
  if (!dateKeyPattern.test(value)) return false;
  const at = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(at.getTime()) && at.toISOString().startsWith(value);
}

/** How far the zone's clock is ahead of UTC at a moment, in milliseconds. */
function offsetAt(at: number, timeZone: string): number {
  const shown = clockAt(new Date(at), timeZone);
  const minute = Math.floor(at / 60_000) * 60_000;
  return Date.parse(`${shown.date}T${shown.time}:00Z`) - minute;
}

/**
 * The moment a zone's clock showed this day and time, or null for no such day.
 * The database answers the same (`timestamp AT TIME ZONE`): a time skipped when
 * clocks go forward counts on from the time before, and a time shown twice when
 * clocks go back is the second.
 */
export function momentAt(
  date: string,
  time: string,
  timeZone = viewerTimeZone(),
): Date | null {
  if (!isDay(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const wanted = Date.parse(`${date}T${time}:00Z`);
  const before = offsetAt(wanted - dayMs, timeZone);
  const after = offsetAt(wanted + dayMs, timeZone);
  // The last days a date can hold have no day after them to compare with.
  if (!Number.isFinite(before) || !Number.isFinite(after)) return null;
  const later = wanted - after;
  return new Date(
    before === after || offsetAt(later, timeZone) === after
      ? later
      : wanted - before,
  );
}

/** A day some days on. Days are counted on the calendar, not in hours. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * dayMs)
    .toISOString()
    .slice(0, 10);
}

/** Days from one day to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / dayMs,
  );
}

/** The first day of the month some months on. */
export function monthStart(date: string, months = 0): string {
  const [year = 0, month = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + months, 1))
    .toISOString()
    .slice(0, 10);
}

/** The day of the week, Sunday being 0. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** The Sunday on or before a day. */
export function weekStart(date: string): string {
  return addDays(date, -weekdayOf(date));
}

/** The moment a day begins. Where clocks change at midnight, that is 1 AM. */
export function startOfDay(date: string, timeZone?: string): Date {
  const at = momentAt(date, '00:00', timeZone);
  if (!at) throw new Error('Choose a valid date.');
  // Midnight can be shown twice; the day begins at the first.
  const earlier = new Date(at.getTime() - 60 * 60_000);
  return dayOf(earlier, timeZone) === date ? earlier : at;
}

/** Whole days from a first day, as a half-open range of moments. */
export function dayRange(
  date: string,
  days = 1,
  timeZone?: string,
): { startsAt: string; endsAt: string } {
  return {
    startsAt: startOfDay(date, timeZone).toISOString(),
    endsAt: startOfDay(addDays(date, days), timeZone).toISOString(),
  };
}

/** A calendar day in words. No zone can move it to another day. */
export function dayLabel(
  date: string,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'full' },
  locale?: string,
): string {
  return new Intl.DateTimeFormat(locale, {
    ...options,
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}

/** A moment as a `datetime-local` control shows it. */
export function dateTimeInput(at: Date | string, timeZone?: string): string {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return '';
  const clock = clockAt(date, timeZone);
  return `${clock.date}T${clock.time}`;
}

/**
 * The moment a `datetime-local` control names, or null when it names none. Text
 * that states its own offset is already a moment, whatever the zone.
 */
export function momentOfInput(value: unknown, timeZone?: string): Date | null {
  const match =
    typeof value === 'string'
      ? /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/.exec(
          value,
        )
      : null;
  if (!match) return null;
  if (!match[3]) return momentAt(match[1]!, match[2]!, timeZone);
  const at = new Date(match[0]);
  return isDay(match[1]!) && Number.isFinite(at.getTime()) ? at : null;
}

/** The zone that decides which day it is where a workspace is. */
export function workspaceTimeZone(
  workspace: { timeZone?: string | null } | null | undefined,
): string {
  return workspace?.timeZone ?? viewerTimeZone();
}

/** A zone as people say it: "America/New_York" is "New York time". */
export function timeZoneLabel(timeZone: string): string {
  if (/^(Etc\/)?(UTC|GMT)$/.test(timeZone)) return 'UTC';
  return `${(timeZone.split('/').at(-1) ?? timeZone).replaceAll('_', ' ')} time`;
}

/** Whether two zones' clocks agree at a moment, whatever they are called. */
export function sameClock(
  at: Date | string,
  one: string,
  other = viewerTimeZone(),
): boolean {
  const moment = new Date(at).getTime();
  return (
    one === other ||
    !Number.isFinite(moment) ||
    offsetAt(moment, one) === offsetAt(moment, other)
  );
}
