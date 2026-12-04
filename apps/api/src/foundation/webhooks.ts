import { createHmac, timingSafeEqual } from 'node:crypto';

/** Transport verification only; domain owners must bind and deduplicate events. */
export function signedBodyDigest(
  key: string | Uint8Array,
  prefix: string,
  body: Uint8Array,
): Buffer {
  return createHmac('sha256', key).update(prefix).update(body).digest();
}

export function equalDigest(expected: Buffer, actual: Buffer): boolean {
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function freshWebhookTimestamp(timestamp: string, now: number): boolean {
  return (
    /^\d{10}$/.test(timestamp) &&
    Number.isFinite(now) &&
    Math.abs(Math.floor(now / 1000) - Number(timestamp)) <= 300
  );
}

export function webhookObject(
  value: unknown,
): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function parseWebhookBody(
  body: Uint8Array,
): Record<string, unknown> | undefined {
  return webhookObject(
    JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)),
  );
}
