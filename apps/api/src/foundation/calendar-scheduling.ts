import {
  calendarStamp,
  calendarText,
  calendarUid,
  foldCalendarLine,
  type CalendarFileEvent,
} from './calendar-file.js';

export type CalendarResponse = 'accepted' | 'tentative' | 'declined';

const occurrencePattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const addressPattern =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

function mailbox(value: string): string {
  if (value.length > 254 || /\s/.test(value) || !addressPattern.test(value)) {
    throw new Error('Invalid calendar mailbox');
  }
  return value.toLowerCase();
}

function mailto(value: string): string {
  const at = value.lastIndexOf('@');
  return `mailto:${encodeURIComponent(value.slice(0, at))}${value.slice(at)}`;
}

function validRevision(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 2147483647;
}

/** Scheduling uses an event revision, not an email delivery attempt number.
 * The organizer is a reply-capable platform-controlled mailbox; the caller
 * must resolve it and authorize the recipient against the canonical event.
 */
export interface CalendarSchedulingEvent extends Omit<
  CalendarFileEvent,
  'sequence' | 'cancelled'
> {
  revision: number;
  organizerEmail: string;
  attendeeEmail: string;
  method: 'REQUEST' | 'CANCEL';
  response: CalendarResponse | 'invited';
  description?: string;
  location?: string;
}

const participantStatus = {
  invited: 'NEEDS-ACTION',
  accepted: 'ACCEPTED',
  tentative: 'TENTATIVE',
  declined: 'DECLINED',
} as const;

/** RFC 5546 scheduling payload. One recipient per message; no private
 * invitation URLs or other attendee addresses. A transport must preserve the
 * corresponding MIME method and handle authenticated REPLY before activation.
 */
export function calendarSchedulingDocument(event: CalendarSchedulingEvent) {
  const organizer = mailbox(event.organizerEmail);
  const attendee = mailbox(event.attendeeEmail);
  if (
    event.id.length !== 36 ||
    !occurrencePattern.test(event.id) ||
    !validRevision(event.revision) ||
    organizer === attendee ||
    !Number.isFinite(event.preparedAt.getTime()) ||
    !(event.endsAt > event.startsAt)
  ) {
    throw new Error('Invalid calendar scheduling event');
  }
  const isRequest = event.method === 'REQUEST';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Becomuna//Event Invitation 1//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${event.method}`,
    'BEGIN:VEVENT',
    `UID:${calendarUid(event.id)}`,
    `SEQUENCE:${event.revision}`,
    `DTSTAMP:${calendarStamp(event.preparedAt)}`,
    `DTSTART:${calendarStamp(event.startsAt)}`,
    `DTEND:${calendarStamp(event.endsAt)}`,
    `SUMMARY:${calendarText(event.title.trim() || 'Event')}`,
    `ORGANIZER:${mailto(organizer)}`,
    isRequest
      ? `ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=${participantStatus[event.response]};RSVP=${event.response === 'invited' ? 'TRUE' : 'FALSE'}:${mailto(attendee)}`
      : `ATTENDEE:${mailto(attendee)}`,
    ...(event.description
      ? [`DESCRIPTION:${calendarText(event.description)}`]
      : []),
    ...(event.location ? [`LOCATION:${calendarText(event.location)}`] : []),
    `STATUS:${isRequest ? 'CONFIRMED' : 'CANCELLED'}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return {
    contentType: `text/calendar; charset=utf-8; method=${event.method}`,
    content: lines.map(foldCalendarLine).join('\r\n') + '\r\n',
  };
}

export interface CalendarReply {
  eventId: string;
  revision: number;
  /** Client-authored DTSTAMP, not trusted transport receipt time. */
  repliedAt: string;
  organizerEmail: string;
  attendeeEmail: string;
  response: CalendarResponse;
}

/** A content-line separator may occur in a quoted parameter (e.g. CN). */
function splitProperty(line: string): [string, string] {
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === '"') quoted = !quoted;
    if (line[i] === ':' && !quoted) {
      return [line.slice(0, i), line.slice(i + 1)];
    }
  }
  throw new Error('Invalid calendar content line');
}

function readReplyStamp(value: string): string {
  if (!/^\d{8}T\d{6}Z$/.test(value))
    throw new Error('Invalid calendar reply timestamp');
  const iso = `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}T${value.slice(9, 11)}:${value.slice(11, 13)}:${value.slice(13, 15)}Z`;
  const stamp = new Date(iso);
  if (!Number.isFinite(stamp.getTime()) || calendarStamp(stamp) !== value) {
    throw new Error('Invalid calendar reply timestamp');
  }
  return stamp.toISOString();
}

function readMailbox(value: string): string {
  if (!/^mailto:/i.test(value)) throw new Error('Invalid calendar address');
  return mailbox(decodeURIComponent(value.slice(7)));
}

/** Parse only a single occurrence REPLY. Reject duplicates, unsupported
 * recurrence and multiple attendees. A parsed message is untrusted: only
 * an authenticated inbound adapter and the invitation command may apply it.
 */
export function parseCalendarReply(content: string): CalendarReply {
  if (new TextEncoder().encode(content).byteLength > 64 * 1024) {
    throw new Error('Calendar reply too large');
  }
  const lines = content
    .replace(/\r\n/g, '\n')
    .replace(/\n[ \t]/g, '')
    .trim()
    .split('\n');
  if (
    lines[0]?.toUpperCase() !== 'BEGIN:VCALENDAR' ||
    lines.at(-1)?.toUpperCase() !== 'END:VCALENDAR'
  ) {
    throw new Error('Invalid calendar reply envelope');
  }
  let state: 'calendar' | 'event' | 'ended' = 'calendar';
  const calendar = new Map<string, string>();
  const event = new Map<string, { head: string; value: string }>();
  for (const line of lines.slice(1, -1)) {
    const upper = line.toUpperCase();
    if (upper === 'BEGIN:VEVENT' && state === 'calendar') {
      state = 'event';
      continue;
    }
    if (upper === 'END:VEVENT' && state === 'event') {
      state = 'ended';
      continue;
    }
    const [head, value] = splitProperty(line);
    const key = head.split(';')[0]?.toUpperCase() ?? '';
    if (key === 'BEGIN' || key === 'END' || /\p{Cc}/u.test(line)) {
      throw new Error('Invalid calendar reply component');
    }
    if (state === 'event') {
      if (
        [
          'UID',
          'SEQUENCE',
          'DTSTAMP',
          'ORGANIZER',
          'ATTENDEE',
          'RECURRENCE-ID',
        ].includes(key)
      ) {
        if (event.has(key)) throw new Error('Duplicate calendar reply field');
        event.set(key, { head, value });
      }
    } else if (key === 'METHOD' || key === 'VERSION') {
      if (calendar.has(key)) throw new Error('Duplicate calendar reply field');
      calendar.set(key, value);
    }
  }
  const uid = event.get('UID')?.value ?? '';
  const eventId = uid.split('@')[0] ?? '';
  const seq = event.get('SEQUENCE')?.value ?? '0';
  const revision = Number(seq);
  const attendee = event.get('ATTENDEE');
  const organizer = event.get('ORGANIZER');
  if (
    state !== 'ended' ||
    calendar.get('VERSION') !== '2.0' ||
    calendar.get('METHOD')?.toUpperCase() !== 'REPLY' ||
    eventId.length !== 36 ||
    !occurrencePattern.test(eventId) ||
    uid.toLowerCase() !== calendarUid(eventId) ||
    !/^\d{1,10}$/.test(seq) ||
    !validRevision(revision) ||
    event.has('RECURRENCE-ID') ||
    !attendee ||
    !organizer
  ) {
    throw new Error('Invalid calendar reply');
  }
  // Quoted CN may contain semicolons: split parameters only outside quotes.
  const parameters =
    attendee.head.match(/(?:[^;"]+|"[^"]*")+/g)?.slice(1) ?? [];
  const statuses = parameters.filter((p) => /^PARTSTAT=/i.test(p));
  const status = statuses[0]?.slice('PARTSTAT='.length).toUpperCase();
  const response =
    status === 'ACCEPTED'
      ? 'accepted'
      : status === 'TENTATIVE'
        ? 'tentative'
        : status === 'DECLINED'
          ? 'declined'
          : undefined;
  if (statuses.length !== 1 || !response) {
    throw new Error('Invalid calendar reply status');
  }
  return {
    eventId: eventId.toLowerCase(),
    revision,
    repliedAt: readReplyStamp(event.get('DTSTAMP')?.value ?? ''),
    organizerEmail: readMailbox(organizer.value),
    attendeeEmail: readMailbox(attendee.value),
    response,
  };
}
