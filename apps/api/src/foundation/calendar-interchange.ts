import { uuidPattern } from './http.js';

export interface CalendarOccurrence {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  state: 'scheduled' | 'cancelled' | 'completed';
}

export interface CalendarExport {
  occurrences: readonly CalendarOccurrence[];
  generatedAt: Date;
}

function stamp(value: Date): string {
  const iso = value.toISOString();
  if (!/^\d{4}-/.test(iso)) throw new Error('Invalid calendar timestamp');
  return iso.replace(/[-:]|\.\d{3}/g, '');
}

function textValue(value: string): string {
  if (
    value.length > 500 ||
    [...value].some((char) => {
      const code = char.charCodeAt(0);
      return (code < 32 && code !== 10 && code !== 13) || code === 127;
    })
  ) {
    throw new Error('Invalid calendar text');
  }
  return value
    .replaceAll('\\', '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,');
}

/** Fold at 75 UTF-8 octets, including the continuation whitespace. */
function fold(line: string): string {
  let size = 0;
  let output = '';
  for (const char of line) {
    const bytes = Buffer.byteLength(char);
    if (size + bytes > 75) {
      output += '\r\n ';
      size = 1;
    }
    output += char;
    size += bytes;
  }
  return output;
}

/** RFC 5545 snapshot export for already-authorized calendar occurrences.
 * No attendees, descriptions, meeting credentials, private addresses or
 * invitation semantics. Recurrences remain expanded canonical events.
 */
export function exportCalendar(input: Readonly<CalendarExport>): string {
  if (input.occurrences.length > 500) {
    throw new Error('Calendar export is too large');
  }
  const now = stamp(input.generatedAt);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Becomuna//Calendar Export 1//EN',
    'CALSCALE:GREGORIAN',
  ];
  const seen = new Set<string>();
  for (const event of input.occurrences) {
    const id = event.id.toLowerCase();
    if (
      !uuidPattern.test(id) ||
      seen.has(id) ||
      !event.title.trim() ||
      !['scheduled', 'cancelled', 'completed'].includes(event.state) ||
      !Number.isFinite(event.startsAt.getTime()) ||
      !Number.isFinite(event.endsAt.getTime()) ||
      event.endsAt <= event.startsAt ||
      stamp(event.endsAt) <= stamp(event.startsAt)
    ) {
      throw new Error('Invalid calendar occurrence');
    }
    seen.add(id);
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + id + '@becomuna',
      'DTSTAMP:' + now,
      'DTSTART:' + stamp(event.startsAt),
      'DTEND:' + stamp(event.endsAt),
      'SUMMARY:' + textValue(event.title),
      'STATUS:' + (event.state === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'),
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
