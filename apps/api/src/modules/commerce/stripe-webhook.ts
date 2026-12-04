import {
  equalDigest,
  freshWebhookTimestamp,
  parseWebhookBody,
  signedBodyDigest,
  webhookObject,
} from '../../foundation/webhooks.js';

const supported = new Set([
  'payment_intent.succeeded',
  'payment_intent.payment_failed',
  'payment_intent.canceled',
  'refund.created',
  'refund.updated',
  'refund.failed',
]);

export interface PaymentEvent {
  provider: string;
  eventId: string;
  reference: string;
  kind: string;
  liveMode: boolean;
  occurredAt: string;
}

/** Normalize a signed signal; retrieve the current provider object before
 * applying any financial state transition. Never settle from a callback alone.
 */
export function readStripeWebhook(
  body: Uint8Array,
  signature: string,
  secret: string,
  now = Date.now(),
): PaymentEvent | undefined {
  const parts = signature.split(',');
  const timestamp = parts.find((part) => part.startsWith('t='))?.slice(2);
  if (
    body.byteLength > 256 * 1024 ||
    signature.length > 2048 ||
    !secret.startsWith('whsec_') ||
    secret.length < 16 ||
    !timestamp ||
    !freshWebhookTimestamp(timestamp, now)
  ) {
    throw new Error('Payment webhook authentication failed');
  }
  const expected = signedBodyDigest(secret, timestamp + '.', body);
  if (
    !parts.some(
      (part) =>
        /^v1=[a-f0-9]{64}$/.test(part) &&
        equalDigest(expected, Buffer.from(part.slice(3), 'hex')),
    )
  ) {
    throw new Error('Payment webhook authentication failed');
  }
  const event = parseWebhookBody(body);
  const kind = event?.['type'];
  const eventId = event?.['id'];
  const liveMode = event?.['livemode'];
  const created = event?.['created'];
  const data = webhookObject(event?.['data']);
  const reference = webhookObject(data?.['object'])?.['id'];
  if (
    typeof kind !== 'string' ||
    !supported.has(kind) ||
    typeof eventId !== 'string' ||
    !/^evt_[A-Za-z0-9_]{1,200}$/.test(eventId) ||
    typeof reference !== 'string' ||
    !/^(pi|re)_[A-Za-z0-9_]{1,200}$/.test(reference) ||
    typeof liveMode !== 'boolean' ||
    typeof created !== 'number' ||
    !Number.isSafeInteger(created) ||
    created < 0 ||
    created > 253402300799
  ) {
    return undefined;
  }
  return {
    provider: 'stripe',
    eventId,
    reference,
    kind,
    liveMode,
    occurredAt: new Date(created * 1000).toISOString(),
  };
}
