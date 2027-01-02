import { createHash, randomBytes } from 'node:crypto';
import {
  foldCalendarLine,
  calendarUid,
  calendarStamp as stamp,
  calendarText as textValue,
} from '../../foundation/calendar-file.js';

/** 256-bit secret, URL-safe, carried only in the feed path. */
export function newCalendarFeedToken(): { token: string; sha256: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, sha256: calendarFeedDigest(token) };
}

export function calendarFeedDigest(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export const calendarFeedTokenPattern = '^[A-Za-z0-9_-]{43}(\\.ics)?$';

export interface CalendarFeedOccurrence {
  id: string;
  title: string;
  sourceKind: string;
  state: string;
  organizationName: string | null;
  startsAt: Date;
  endsAt: Date;
}

const sourceCategory: Record<string, string> = {
  learning: 'Class session',
  teaching: 'Teaching',
  event: 'Event',
  conference: 'Conference',
  supervision: 'Supervision',
  personal: 'Appointment',
  closure: 'No classes',
  due: 'Due date',
  family: 'Family',
};

/** Deadlines, closures and a dependent's schedule inform; they do not make
 * the person busy. */
const freeSources = new Set(['due', 'closure', 'family']);

/** Subscription calendar: titles, times, state and organization only. No
 * attendees, descriptions, rooms, meeting links or invitation semantics. */
export function calendarFeedDocument(
  occurrences: readonly CalendarFeedOccurrence[],
  generatedAt: Date,
): string {
  const now = stamp(generatedAt);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Becomuna//My Calendar Feed 1//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'NAME:Becomuna',
    'X-WR-CALNAME:Becomuna',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];
  for (const item of occurrences) {
    // A due date is an instant: DTSTART alone (RFC 5545 3.6.1).
    const instantOnly =
      (item.sourceKind === 'due' || item.sourceKind === 'family') &&
      item.endsAt.getTime() === item.startsAt.getTime();
    if (item.endsAt <= item.startsAt && !instantOnly) continue;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${calendarUid(item.id)}`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(item.startsAt)}`,
      ...(instantOnly ? [] : [`DTEND:${stamp(item.endsAt)}`]),
      `SUMMARY:${textValue(item.title.trim() || 'Busy')}`,
      `CATEGORIES:${textValue(sourceCategory[item.sourceKind] ?? 'Event')}`,
      ...(item.organizationName
        ? [`DESCRIPTION:${textValue(item.organizationName)}`]
        : []),
      `STATUS:${item.state === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'}`,
      freeSources.has(item.sourceKind) ? 'TRANSP:TRANSPARENT' : 'TRANSP:OPAQUE',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldCalendarLine).join('\r\n') + '\r\n';
}
