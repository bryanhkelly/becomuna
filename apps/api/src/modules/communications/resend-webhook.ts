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

/** Verify exact bytes before parsing. The caller owns bounded HTTP ingestion,
 * event deduplication, provider-account binding and persistence.
 */
export function readResendWebhook(
  body: Uint8Array,
  headers: Headers,
  secret: string,
  now = Date.now(),
): EmailDeliveryEvent | undefined {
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
