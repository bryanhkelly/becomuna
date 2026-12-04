import { createHmac, timingSafeEqual } from 'node:crypto';
import { uuidPattern } from '../../foundation/http.js';
import type { EmailDeliveryEvent } from './email-provider.js';

const maxBytes = 64 * 1024;
const stateByType = new Map<string, EmailDeliveryEvent['state']>([
  ['email.sent', 'accepted'],
  ['email.delivered', 'delivered'],
  ['email.bounced', 'bounced'],
  ['email.complained', 'complained'],
  ['email.failed', 'failed'],
  ['email.suppressed', 'suppressed'],
]);

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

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
    body.byteLength > maxBytes ||
    !/^whsec_[A-Za-z0-9+/=]+$/.test(secret) ||
    !validId(id) ||
    !timestamp ||
    !/^\d{10}$/.test(timestamp) ||
    !signatures ||
    signatures.length > 2048 ||
    !Number.isFinite(now) ||
    Math.abs(Math.floor(now / 1000) - Number(timestamp)) > 300
  ) {
    throw new Error('Email webhook authentication failed');
  }
  const key = Buffer.from(secret.slice(6), 'base64');
  const expected = createHmac('sha256', key)
    .update(id + '.' + timestamp + '.')
    .update(body)
    .digest();
  if (
    key.length < 16 ||
    !signatures.split(/\s+/).some((part) => {
      if (!/^v1,[A-Za-z0-9+/=]+$/.test(part)) return false;
      const actual = Buffer.from(part.slice(3), 'base64');
      return (
        actual.length === expected.length && timingSafeEqual(actual, expected)
      );
    })
  ) {
    throw new Error('Email webhook authentication failed');
  }

  let event: Record<string, unknown> | undefined;
  try {
    event = record(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)),
    );
  } catch {
    throw new Error('Email webhook payload is invalid');
  }
  const type = event?.['type'];
  const state = typeof type === 'string' ? stateByType.get(type) : undefined;
  if (!state) return undefined;
  const data = record(event?.['data']);
  const deliveryId = record(data?.['tags'])?.['becomuna_delivery_id'];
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
