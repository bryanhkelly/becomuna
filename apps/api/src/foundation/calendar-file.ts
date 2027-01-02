const encoder = new TextEncoder();

export function calendarStamp(value: Date): string {
  return value.toISOString().replace(/[-:]|\.\d{3}/g, '');
}

/** RFC 5545 TEXT on one line: whitespace collapsed, control characters
 * dropped, specials escaped. */
export function calendarText(value: string): string {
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
export function foldCalendarLine(line: string): string {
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

/** The occurrence identity is shared by exports, feeds and scheduling. */
export function calendarUid(id: string): string {
  return `${id.toLowerCase()}@becomuna`;
}

export interface CalendarFileEvent {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  /** Fixed by the first attempt, so a retry sends the same file. */
  preparedAt: Date;
  /** Rises with each message about the event, so a calendar keeps the last. */
  sequence: number;
  cancelled: boolean;
}

/**
 * One event to add to, update in or take off a calendar. It is published, not
 * a scheduling request: a calendar's own reply button would write to a mailbox
 * nobody reads, so the guest answers with the link in the email. Never put
 * a recipient-specific access token in a portable calendar file.
 */
export function calendarFileDocument(event: CalendarFileEvent): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Becomuna//Event Invitation 1//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${calendarUid(event.id)}`,
    `SEQUENCE:${event.sequence}`,
    `DTSTAMP:${calendarStamp(event.preparedAt)}`,
    `DTSTART:${calendarStamp(event.startsAt)}`,
    `DTEND:${calendarStamp(event.endsAt)}`,
    `SUMMARY:${calendarText(event.title.trim() || 'Event')}`,
    `STATUS:${event.cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(foldCalendarLine).join('\r\n') + '\r\n';
}
