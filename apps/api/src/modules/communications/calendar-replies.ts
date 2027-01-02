import {
  parseCalendarReply,
  type CalendarReply,
} from '../../foundation/calendar-scheduling.js';

/** Produced only by an inbound transport adapter after authenticating its
 * provider event and independently verifying the exact sender mailbox.
 * A signed webhook, unverified From header, SPF/DKIM domain alone, or a
 * display name is not sufficient to construct this envelope. */
export interface AuthenticatedCalendarReply {
  provider: string;
  /** Stable identifier of the configured provider account, not a header. */
  accountId: string;
  eventId: string;
  /** Authenticated provider receipt time (not an email header). */
  receivedAt: string;
  /** Exact authenticated attendee address; not an unverified From header. */
  verifiedSender: string | null;
  /** Envelope recipient resolved by the authenticated provider. */
  recipient: string;
  /** Single decoded text/calendar MIME part, bounded before parsing. */
  calendar: string;
}

export interface CalendarReplyCommand extends CalendarReply {
  provider: string;
  accountId: string;
  providerEventId: string;
  receivedAt: string;
}

export type CalendarReplyResult = 'applied' | 'duplicate' | 'ignored';

/** The owner must atomically bind the configured account, organizer mailbox,
 * occurrence, current revision and active recipient; confirm that this
 * attendee was sent a native request; persist through the same invitation
 * response command as web RSVP; reject stale reply timestamps relative to
 * the sent invitation and more recent responses; and deduplicate (provider,
 * account, event).
 * It must not resolve an occurrence solely by user-supplied UID, nor use a
 * read-then-write sequence across transactions. */
export interface CalendarReplyRepository {
  apply(command: Readonly<CalendarReplyCommand>): Promise<CalendarReplyResult>;
}

const opaqueId = /^[A-Za-z0-9._:/-]{1,128}$/;

/** Provider-independent trusted boundary. This deliberately has no HTTP route
 * or provider activation: the signed transport and atomic owner command are
 * both prerequisites. Invalid replies never reach the mutation boundary. */
export async function processCalendarReply(
  envelope: Readonly<AuthenticatedCalendarReply>,
  configured: Readonly<{
    provider: string;
    accountId: string;
    organizerEmail: string;
  }>,
  repository: CalendarReplyRepository,
): Promise<CalendarReplyResult> {
  const receivedAt = Date.parse(envelope.receivedAt);
  if (
    !Number.isFinite(receivedAt) ||
    !opaqueId.test(envelope.provider) ||
    !opaqueId.test(envelope.accountId) ||
    !opaqueId.test(envelope.eventId) ||
    envelope.provider !== configured.provider ||
    envelope.accountId !== configured.accountId ||
    !envelope.verifiedSender ||
    envelope.recipient.toLowerCase() !== configured.organizerEmail.toLowerCase()
  )
    return 'ignored';

  let reply: CalendarReply;
  try {
    reply = parseCalendarReply(envelope.calendar);
  } catch {
    return 'ignored';
  }
  if (
    // A client-authored DTSTAMP cannot be later than its authenticated
    // receipt beyond a small clock-skew allowance.
    Date.parse(reply.repliedAt) > receivedAt + 5 * 60_000 ||
    reply.organizerEmail !== configured.organizerEmail.toLowerCase() ||
    reply.attendeeEmail !== envelope.verifiedSender.toLowerCase()
  )
    return 'ignored';

  return repository.apply({
    ...reply,
    provider: envelope.provider,
    accountId: envelope.accountId,
    providerEventId: envelope.eventId,
    receivedAt: new Date(receivedAt).toISOString(),
  });
}
