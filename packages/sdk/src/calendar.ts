import type { paths } from './generated/schema.js';
import { createBecomunaClient, type BecomunaClientOptions } from './index.js';

const uuidPattern =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const encoder = new TextEncoder();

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

export interface ClassCalendarQuery {
  classId: string;
  organizationId?: string;
  operationId?: string;
  siteId?: string;
  signal?: AbortSignal;
}

export interface ClassCalendarFile {
  filename: string;
  contentType: 'text/calendar';
  content: string;
  occurrenceCount: number;
}

type SchedulePage =
  paths['/api/v1/classes/{classId}/schedule']['get']['responses'][200]['content']['application/json'];

function readSchedulePage(
  client: ReturnType<typeof createBecomunaClient>,
  input: ClassCalendarQuery,
  cursor: string | null,
): Promise<{ data?: SchedulePage | undefined; response: Response }> {
  return client.GET('/api/v1/classes/{classId}/schedule', {
    ...(input.signal ? { signal: input.signal } : {}),
    params: {
      path: { classId: input.classId },
      header: {
        ...(input.organizationId
          ? { 'x-becomuna-organization': input.organizationId }
          : {}),
        ...(input.operationId
          ? { 'x-becomuna-operation': input.operationId }
          : {}),
        ...(input.siteId ? { 'x-becomuna-site': input.siteId } : {}),
      },
      query: { limit: 50, ...(cursor ? { cursor } : {}) },
    },
  });
}

/** An authenticated, bounded snapshot of the canonical Class schedule.
 * Pin the credential and workspace for the entire read. Never return a
 * partially fetched or unauthorized calendar. No provider calls or writes.
 */
export async function exportClassCalendar(
  options: BecomunaClientOptions,
  query: Readonly<ClassCalendarQuery>,
): Promise<ClassCalendarFile> {
  const input = { ...query };
  const credential = options.accessToken?.();
  if (
    !credential ||
    !uuidPattern.test(input.classId) ||
    (input.organizationId !== undefined &&
      !uuidPattern.test(input.organizationId)) ||
    (!input.organizationId && (input.operationId || input.siteId)) ||
    (input.operationId !== undefined && !uuidPattern.test(input.operationId)) ||
    (input.siteId !== undefined && !uuidPattern.test(input.siteId))
  ) {
    throw new Error('Calendar export unavailable');
  }
  const client = createBecomunaClient({
    ...options,
    accessToken: () => credential,
  });
  function requireCurrentCredential() {
    if (input.signal?.aborted || options.accessToken?.() !== credential) {
      throw new Error('Calendar export cancelled');
    }
  }
  const occurrences: CalendarOccurrence[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  for (let page = 0; page < 11; page += 1) {
    requireCurrentCredential();
    const response = await readSchedulePage(client, input, cursor);
    requireCurrentCredential();
    if (!response.data || !response.response.ok) {
      throw new Error('Calendar export unavailable');
    }
    for (const row of response.data.items) {
      if (row.startsAt === null && row.endsAt === null && row.title === null) {
        continue;
      }
      if (row.startsAt === null || row.endsAt === null || row.title === null) {
        throw new Error('Calendar occurrence incomplete');
      }
      const state = row.state === 'in_progress' ? 'scheduled' : row.state;
      if (
        state !== 'scheduled' &&
        state !== 'cancelled' &&
        state !== 'completed'
      ) {
        throw new Error('Calendar occurrence unavailable');
      }
      occurrences.push({
        id: row.id,
        title: row.title,
        startsAt: new Date(row.startsAt),
        endsAt: new Date(row.endsAt),
        state,
      });
    }
    if (occurrences.length > 500) {
      throw new Error('Calendar export is too large');
    }
    cursor = response.data.nextCursor;
    if (!cursor) {
      return {
        filename: 'becomuna-class-' + input.classId + '.ics',
        contentType: 'text/calendar',
        content: exportCalendar({ occurrences, generatedAt: new Date() }),
        occurrenceCount: occurrences.length,
      };
    }
    if (seen.has(cursor)) throw new Error('Calendar export incomplete');
    seen.add(cursor);
  }
  throw new Error('Calendar export incomplete');
}
