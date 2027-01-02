import { uuidPattern } from '../../foundation/http.js';
import {
  equalDigest,
  freshWebhookTimestamp,
  parseWebhookBody,
  signedBodyDigest,
  webhookObject,
} from '../../foundation/webhooks.js';
import type { EmailDeliveryEvent } from './email-provider.js';

export const resendWebhookMaxBytes = 64 * 1024;

export class ResendWebhookAuthenticationError extends Error {}
export class ResendWebhookPayloadError extends Error {}
const stateByType = new Map<string, EmailDeliveryEvent['state']>([
  ['email.sent', 'sent'],
  ['email.delivered', 'delivered'],
  ['email.bounced', 'bounced'],
  ['email.complained', 'complained'],
  ['email.failed', 'failed'],
  ['email.suppressed', 'suppressed'],
]);

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

/** Shared exact-byte authentication for receipts and inbound email metadata. */
function authenticatedResendEvent(
  body: Uint8Array,
  headers: Headers,
  secret: string,
  now = Date.now(),
) {
  const id = headers.get('svix-id');
  const timestamp = headers.get('svix-timestamp');
  const signatures = headers.get('svix-signature');
  if (
    body.byteLength > resendWebhookMaxBytes ||
    !/^whsec_[A-Za-z0-9+/=]+$/.test(secret) ||
    !validId(id) ||
    !timestamp ||
    !signatures ||
    signatures.length > 2048 ||
    !freshWebhookTimestamp(timestamp, now)
  ) {
    throw new ResendWebhookAuthenticationError(
      'Email webhook authentication failed',
    );
  }
  const key = Buffer.from(secret.slice(6), 'base64');
  const expected = signedBodyDigest(key, id + '.' + timestamp + '.', body);
  if (
    key.length < 16 ||
    !signatures.split(/\s+/).some((part) => {
      if (!/^v1,[A-Za-z0-9+/=]+$/.test(part)) return false;
      const actual = Buffer.from(part.slice(3), 'base64');
      return equalDigest(expected, actual);
    })
  ) {
    throw new ResendWebhookAuthenticationError(
      'Email webhook authentication failed',
    );
  }

  let event: Record<string, unknown> | undefined;
  try {
    event = parseWebhookBody(body);
  } catch {
    throw new ResendWebhookPayloadError('Email webhook payload is invalid');
  }
  return { id, event };
}

/** Verify exact bytes before parsing. The caller owns bounded HTTP ingestion,
 * event deduplication, provider-account binding and persistence.
 */
export function readResendWebhook(
  body: Uint8Array,
  headers: Headers,
  secret: string,
  now = Date.now(),
): EmailDeliveryEvent | undefined {
  const { id, event } = authenticatedResendEvent(body, headers, secret, now);
  const type = event?.['type'];
  const state = typeof type === 'string' ? stateByType.get(type) : undefined;
  if (!state) return undefined;
  const data = webhookObject(event?.['data']);
  const deliveryId = webhookObject(data?.['tags'])?.['becomuna_delivery_id'];
  const reference = data?.['email_id'];
  const occurredAt = event?.['created_at'];
  if (
    typeof deliveryId !== 'string' ||
    !uuidPattern.test(deliveryId) ||
    !validId(reference) ||
    typeof occurredAt !== 'string' ||
    !Number.isFinite(Date.parse(occurredAt))
  ) {
    return undefined;
  }
  return {
    provider: 'resend',
    eventId: id,
    reference,
    deliveryId,
    occurredAt: new Date(occurredAt).toISOString(),
    state,
  };
}

/**
 * Authenticated Resend notification identifying a candidate calendar part.
 * Resend's email.received payload carries To and From headers and attachment
 * metadata, NOT proof of an authenticated attendee or SMTP envelope routing.
 * Do not apply RSVP using these identifiers alone. The receiving adapter
 * must retrieve the attachment using the configured account and independently
 * verify the exact sender and recipient before constructing a trusted reply.
 */
export interface ResendCalendarReplyCandidate {
  providerEventId: string;
  emailId: string;
  attachmentId: string;
  receivedAt: string;
}

export function readResendCalendarReplyCandidate(
  body: Uint8Array,
  headers: Headers,
  secret: string,
  expectedMailbox: string,
  now = Date.now(),
): ResendCalendarReplyCandidate | undefined {
  const { id, event } = authenticatedResendEvent(body, headers, secret, now);
  if (event?.['type'] !== 'email.received') return undefined;
  const data = webhookObject(event['data']);
  const emailId = data?.['email_id'];
  const recipients = data?.['to'];
  const attachments = data?.['attachments'];
  const received = data?.['created_at'];
  if (
    !validId(emailId) ||
    typeof received !== 'string' ||
    !Number.isFinite(Date.parse(received)) ||
    Date.parse(received) > now + 5 * 60_000 ||
    !Array.isArray(recipients) ||
    recipients.length !== 1 ||
    typeof recipients[0] !== 'string' ||
    recipients[0].toLowerCase() !== expectedMailbox.toLowerCase() ||
    !Array.isArray(attachments) ||
    attachments.length > 20
  )
    return undefined;
  const calendarParts = attachments.map(webhookObject).filter((attachment) => {
    const mediaType = attachment?.['content_type'];
    return (
      typeof mediaType === 'string' &&
      mediaType.length <= 256 &&
      mediaType.split(';')[0]?.trim().toLowerCase() === 'text/calendar'
    );
  });
  if (calendarParts.length !== 1) return undefined;
  const attachmentId = calendarParts[0]?.['id'];
  if (!validId(attachmentId)) return undefined;
  const media = calendarParts[0]?.['content_type'];
  if (typeof media !== 'string') return undefined;
  const methods = media
    .split(';')
    .slice(1)
    .map((part) => part.trim())
    .filter((part) => /^method\s*=/i.test(part));
  if (
    methods.length > 1 ||
    (methods[0] && !/^method\s*=\s*(?:"REPLY"|REPLY)$/i.test(methods[0]))
  )
    return undefined;
  return {
    providerEventId: id,
    emailId,
    attachmentId,
    receivedAt: new Date(received).toISOString(),
  };
}
