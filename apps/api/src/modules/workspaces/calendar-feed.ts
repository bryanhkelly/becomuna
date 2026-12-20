import { createHash, randomBytes } from 'node:crypto';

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

const encoder = new TextEncoder();

function stamp(value: Date): string {
  return value.toISOString().replace(/[-:]|\.\d{3}/g, '');
}

/** RFC 5545 TEXT on one line: whitespace collapsed, control characters
 * dropped, specials escaped. */
function textValue(value: string): string {
  return [...value.replace(/\s+/g, ' ')]
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('')
    .slice(0, 500)
    .replaceAll('\\', '\\\\')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,');
}

/** Fold at 75 UTF-8 octets, including the continuation whitespace. */
function fold(line: string): string {
  let size = 0;
  let output = '';
  for (const char of line) {
    const bytes = encoder.encode(char).byteLength;
    if (size + bytes > 75) {
      output += '\r\n ';
      size = 1;
    }
    output += char;
    size += bytes;
  }
  return output;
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
      `UID:${item.id.toLowerCase()}@becomuna`,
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
  return lines.map(fold).join('\r\n') + '\r\n';
}
