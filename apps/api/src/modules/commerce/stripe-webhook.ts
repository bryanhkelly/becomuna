import { createHash } from 'node:crypto';
import { uuidPattern } from '../../foundation/http.js';
import {
  equalDigest,
  freshWebhookTimestamp,
  parseWebhookBody,
  signedBodyDigest,
  webhookObject,
} from '../../foundation/webhooks.js';
import { stripeConnectedAccountPattern } from './stripe-account.js';

const supported = new Set([
  'payment_intent.succeeded',
  'payment_intent.payment_failed',
  'payment_intent.canceled',
  'refund.created',
  'refund.updated',
  'refund.failed',
  'charge.dispute.created',
  'charge.dispute.updated',
  'charge.dispute.closed',
  'charge.dispute.funds_withdrawn',
  'charge.dispute.funds_reinstated',
]);

function referenceMatches(kind: string, reference: string): boolean {
  if (kind.startsWith('payment_intent.')) return reference.startsWith('pi_');
  if (kind.startsWith('refund.')) return reference.startsWith('re_');
  return /^(du|dp)_/.test(reference);
}

export interface PaymentEvent {
  provider: string;
  eventId: string;
  reference: string;
  kind: string;
  liveMode: boolean;
  occurredAt: string;
  replayKey: string;
  signalHash: string;
  /** Order named in the signed payment metadata; verified again by readback. */
  orderId?: string;
  /** Becomuna refund named in the signed refund metadata. */
  refundId?: string;
}

/** Normalize a signed signal; retrieve the current provider object before
 * applying any financial state transition. Never settle from a callback alone.
 */
export function readStripeWebhook(
  body: Uint8Array,
  signature: string,
  secret: string,
  scope: Readonly<{
    organizationId: string;
    liveMode: boolean;
    connectedAccount?: string;
  }>,
  now = Date.now(),
): PaymentEvent | undefined {
  if (signature.length > 2048)
    throw new Error('Payment webhook authentication failed');
  const parts = signature.split(',');
  const timestamp = parts.find((part) => part.startsWith('t='))?.slice(2);
  if (
    !uuidPattern.test(scope.organizationId) ||
    (scope.connectedAccount !== undefined &&
      !stripeConnectedAccountPattern.test(scope.connectedAccount)) ||
    body.byteLength > 256 * 1024 ||
    parts.filter((part) => part.startsWith('t=')).length !== 1 ||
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
  const object = webhookObject(data?.['object']);
  const reference = object?.['id'];
  const metadata = webhookObject(object?.['metadata']);
  const orderId = metadata?.['becomuna_order_id'];
  const refundId = metadata?.['becomuna_refund_id'];
  if (
    typeof kind !== 'string' ||
    !supported.has(kind) ||
    typeof eventId !== 'string' ||
    !/^evt_[A-Za-z0-9_]{1,200}$/.test(eventId) ||
    typeof reference !== 'string' ||
    !/^(pi|re|du|dp)_[A-Za-z0-9_]{1,200}$/.test(reference) ||
    !referenceMatches(kind, reference) ||
    typeof liveMode !== 'boolean' ||
    liveMode !== scope.liveMode ||
    event?.['account'] !== scope.connectedAccount ||
    typeof created !== 'number' ||
    !Number.isSafeInteger(created) ||
    created < 0 ||
    created > 253402300799
  ) {
    return undefined;
  }
  // Scope comes from trusted endpoint configuration. Delivery signatures
  // rotate on retry. Persist the identity and compare the normalized signal
  // in the same transaction as any financial effect.
  const replayKey = createHash('sha256')
    .update(
      JSON.stringify([
        'stripe',
        scope.organizationId.toLowerCase(),
        scope.connectedAccount ?? null,
        liveMode,
        eventId,
      ]),
    )
    .digest('hex');
  const signalHash = createHash('sha256')
    .update(JSON.stringify([replayKey, kind, reference, created]))
    .digest('hex');
  return {
    replayKey,
    signalHash,
    provider: 'stripe',
    eventId,
    reference,
    kind,
    liveMode,
    occurredAt: new Date(created * 1000).toISOString(),
    ...(typeof orderId === 'string' && uuidPattern.test(orderId)
      ? { orderId: orderId.toLowerCase() }
      : {}),
    ...(typeof refundId === 'string' && uuidPattern.test(refundId)
      ? { refundId: refundId.toLowerCase() }
      : {}),
  };
}
