import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { reconcileResendReceipt } from '../src/modules/communications/dispatch-receipts.js';
import { readResendWebhook } from '../src/modules/communications/resend-webhook.js';

const now = Date.parse('2026-12-04T18:00:00Z');
const secret = Buffer.alloc(32, 5);
const signingSecret = 'whsec_' + secret.toString('base64');
const deliveryId = '11111111-1111-4111-8111-111111111111';
const payload = {
  type: 'email.delivered',
  created_at: new Date(now).toISOString(),
  data: {
    email_id: 'provider-123',
    tags: { becomuna_delivery_id: deliveryId },
    to: ['private@example.test'],
  },
};

function signed(value: unknown) {
  const body = Buffer.from(JSON.stringify(value));
  const timestamp = String(now / 1000);
  const id = 'msg_example';
  const signature = createHmac('sha256', secret)
    .update(id + '.' + timestamp + '.')
    .update(body)
    .digest('base64');
  return {
    body,
    headers: new Headers({
      'svix-id': id,
      'svix-timestamp': timestamp,
      'svix-signature': 'v1,' + signature,
    }),
  };
}

void test('authenticated delivery event contains only correlation evidence', () => {
  const { body, headers } = signed(payload);
  assert.deepEqual(readResendWebhook(body, headers, signingSecret, now), {
    provider: 'resend',
    eventId: 'msg_example',
    reference: 'provider-123',
    deliveryId,
    occurredAt: new Date(now).toISOString(),
    state: 'delivered',
  });
});

void test('tampered and stale webhooks fail authentication', () => {
  const { body, headers } = signed(payload);
  assert.throws(
    () =>
      readResendWebhook(
        Buffer.concat([body, Buffer.from(' ')]),
        headers,
        signingSecret,
        now,
      ),
    /authentication failed/,
  );
  assert.throws(
    () => readResendWebhook(body, headers, signingSecret, now + 301_000),
    /authentication failed/,
  );
  assert.throws(
    () => readResendWebhook(body, new Headers(), signingSecret, now),
    /authentication failed/,
  );
});

void test('unrelated events cannot assert delivery', () => {
  for (const value of [
    { ...payload, type: 'email.opened' },
    { ...payload, data: { email_id: 'provider-123' } },
    { ...payload, data: { ...payload.data, email_id: '' } },
  ]) {
    const { body, headers } = signed(value);
    assert.equal(
      readResendWebhook(body, headers, signingSecret, now),
      undefined,
    );
  }
});

void test('authenticated sent events reconcile without treating send as delivery', async () => {
  const { body, headers } = signed({ ...payload, type: 'email.sent' });
  let calls = 0;
  const repository = {
    recordReceipt(event: NonNullable<ReturnType<typeof readResendWebhook>>) {
      calls += 1;
      assert.equal(event.state, 'sent');
      return Promise.resolve(true);
    },
  };
  assert.equal(
    await reconcileResendReceipt(repository, body, headers, signingSecret, now),
    'recorded',
  );
  await assert.rejects(
    reconcileResendReceipt(
      repository,
      Buffer.concat([body, Buffer.from(' ')]),
      headers,
      signingSecret,
      now,
    ),
    /authentication failed/,
  );
  assert.equal(calls, 1);
});
