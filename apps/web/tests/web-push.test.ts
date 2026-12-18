import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applicationServerKey,
  pushDeviceState,
  pushSubscriptionBody,
  pushSupported,
} from '../src/lib/web-push.js';

void test('the VAPID key decodes from URL-safe base64 without padding', () => {
  const bytes = Uint8Array.from(
    { length: 65 },
    (_, index) => (index * 7) % 256,
  );
  const encoded = Buffer.from(bytes).toString('base64url');
  assert.deepEqual(applicationServerKey(encoded), bytes);
});

void test('a subscription without keys is not registered', () => {
  assert.equal(
    pushSubscriptionBody({ endpoint: 'https://push.example/a' }),
    null,
  );
  assert.deepEqual(
    pushSubscriptionBody(
      { endpoint: 'https://push.example/a', keys: { p256dh: 'k', auth: 'a' } },
      'x'.repeat(400),
    ),
    {
      endpoint: 'https://push.example/a',
      keys: { p256dh: 'k', auth: 'a' },
      userAgent: 'x'.repeat(300),
    },
  );
});

void test('the device state explains why push cannot be turned on', () => {
  const base = {
    supported: true,
    publicKey: 'key',
    permission: 'default',
    endpoint: null,
    registered: [] as string[],
  };
  assert.equal(pushDeviceState({ ...base, supported: false }), 'unsupported');
  assert.equal(pushDeviceState({ ...base, publicKey: null }), 'unavailable');
  assert.equal(pushDeviceState({ ...base, permission: 'denied' }), 'blocked');
  assert.equal(pushDeviceState(base), 'off');
  // A browser subscription the server does not know is still off.
  assert.equal(pushDeviceState({ ...base, endpoint: 'https://p/1' }), 'off');
  assert.equal(
    pushDeviceState({
      ...base,
      endpoint: 'https://p/1',
      registered: ['https://p/1'],
    }),
    'on',
  );
  assert.equal(pushSupported({}), false);
});
