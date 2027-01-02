import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { reconcileResendReceipt } from '../src/modules/communications/dispatch-receipts.js';
import {
  readResendCalendarReplyCandidate,
  readResendWebhook,
} from '../src/modules/communications/resend-webhook.js';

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

const received = {
  type: 'email.received',
  created_at: new Date(now).toISOString(),
  data: {
    email_id: 'incoming-email',
    created_at: new Date(now).toISOString(),
    from: 'Forged Display <guest@example.test>',
    to: ['calendar@example.test'],
    attachments: [
      {
        id: 'attachment-1',
        filename: 'response.ics',
        content_type: 'text/calendar; method=REPLY',
      },
    ],
  },
};
const mailbox = 'calendar@example.test';

void test('signed inbound notification selects one candidate part without treating From as verified', () => {
  const { body, headers } = signed(received);
  const result = readResendCalendarReplyCandidate(
    body,
    headers,
    signingSecret,
    mailbox,
    now,
  );
  assert.deepEqual(result, {
    providerEventId: 'msg_example',
    emailId: 'incoming-email',
    attachmentId: 'attachment-1',
    receivedAt: new Date(now).toISOString(),
  });
  assert.equal(readResendWebhook(body, headers, signingSecret, now), undefined);
});

void test('ambiguous or wrong-mailbox envelopes and wrong media types are ignored', () => {
  const cases = [
    { ...received, type: 'email.delivered' },
    { ...received, data: { ...received.data, created_at: 'invalid' } },
    {
      ...received,
      data: {
        ...received.data,
        created_at: new Date(now + 301_000).toISOString(),
      },
    },
    ...[
      'text/calendar; method=REQUEST',
      'text/calendar; method=REPLY; method=CANCEL',
    ].map((content_type) => ({
      ...received,
      data: {
        ...received.data,
        attachments: [{ ...received.data.attachments[0], content_type }],
      },
    })),
    { ...received, data: { ...received.data, to: ['other@example.test'] } },
    {
      ...received,
      data: { ...received.data, to: [mailbox, 'other@example.test'] },
    },
    {
      ...received,
      data: {
        ...received.data,
        attachments: [
          ...received.data.attachments,
          ...received.data.attachments,
        ],
      },
    },
    {
      ...received,
      data: {
        ...received.data,
        attachments: [
          {
            ...received.data.attachments[0],
            content_type: 'application/octet-stream',
          },
        ],
      },
    },
  ];
  for (const candidate of cases) {
    const { body, headers } = signed(candidate);
    assert.equal(
      readResendCalendarReplyCandidate(
        body,
        headers,
        signingSecret,
        mailbox,
        now,
      ),
      undefined,
    );
  }
});

void test('an inbound event must authenticate exact bytes before selecting metadata', () => {
  const { body, headers } = signed(received);
  assert.throws(
    () =>
      readResendCalendarReplyCandidate(
        Buffer.concat([body, Buffer.from(' ')]),
        headers,
        signingSecret,
        mailbox,
        now,
      ),
    /authentication failed/,
  );
});
