import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import type { EmailDeliveryEvent } from '../../src/modules/communications/email-provider.js';

const path = '/api/v1/providers/resend/webhook';
const key = Buffer.alloc(32, 7);
const secret = 'whsec_' + key.toString('base64');

void test('Resend signed HTTP receipt uses raw bytes and rejects tampering', async () => {
  const events: EmailDeliveryEvent[] = [];
  const app = await createApp(
    loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'fatal' }),
    {
      resendReceiptTarget: {
        secret,
        repository: {
          recordReceipt(event) {
            events.push(event);
            return Promise.resolve(true);
          },
        },
      },
    },
  );
  try {
    const now = Date.now();
    const timestamp = String(Math.floor(now / 1000));
    const id = 'evt_receipt_http';
    const payload = JSON.stringify({
      type: 'email.delivered',
      created_at: new Date(now).toISOString(),
      data: {
        email_id: 'provider-http',
        tags: {
          becomuna_delivery_id: '11111111-1111-4111-8111-111111111111',
        },
      },
    });
    const signature = createHmac('sha256', key)
      .update(id + '.' + timestamp + '.')
      .update(payload)
      .digest('base64');
    const headers = {
      'content-type': 'application/json',
      'svix-id': id,
      'svix-timestamp': timestamp,
      'svix-signature': 'v1,' + signature,
    };
    const accepted = await app.inject({
      method: 'POST',
      url: path,
      headers,
      payload,
    });
    assert.equal(accepted.statusCode, 204);
    assert.equal(events.length, 1);
    assert.equal(events[0]?.state, 'delivered');
    const tampered = await app.inject({
      method: 'POST',
      url: path,
      headers,
      payload: payload + ' ',
    });
    assert.equal(tampered.statusCode, 401);
    assert.equal(events.length, 1);
    const unsigned = await app.inject({
      method: 'POST',
      url: path,
      headers: { 'content-type': 'application/json' },
      payload,
    });
    assert.equal(unsigned.statusCode, 401);
    assert.equal(events.length, 1);
    const oversized = await app.inject({
      method: 'POST',
      url: path,
      headers,
      payload: 'x'.repeat(65_537),
    });
    assert.equal(oversized.statusCode, 413);
    assert.equal(events.length, 1);
  } finally {
    await app.close();
  }
});
