import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { SignJWT } from 'jose';
import { verifyLiveKitWebhook } from '../src/foundation/livekit-webhook.js';

const key = {
  apiKey: 'fixture-project-key',
  apiSecret: 'fixture-project-signing-secret-123456789',
};
const body = Buffer.from(
  '{"id":"EV_fixture","event":"participant_joined","room":{"name":"room"}}',
);

function sign(
  bytes: Buffer,
  options: { issuer?: string; expires?: number; omitDigest?: boolean } = {},
) {
  const now = Math.floor(Date.now() / 1000);
  const digest = createHash('sha256').update(bytes).digest('base64');
  return new SignJWT(options.omitDigest ? {} : { sha256: digest })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(options.issuer ?? key.apiKey)
    .setIssuedAt(now)
    .setExpirationTime(options.expires ?? now + 60)
    .sign(Buffer.from(key.apiSecret));
}

void test('authenticated webhook preserves event identity and digest', async () => {
  const token = await sign(body);
  const result = await verifyLiveKitWebhook(body, token, key);
  assert.equal(result.eventId, 'EV_fixture');
  assert.equal(result.eventType, 'participant_joined');
  assert.equal(
    result.payloadDigest,
    createHash('sha256').update(body).digest('hex'),
  );
  assert.deepEqual(result.payload, JSON.parse(body.toString()));
});

void test('webhooks reject modified bytes, wrong project and expired JWT', async () => {
  const token = await sign(body);
  const expired = await sign(body, {
    expires: Math.floor(Date.now() / 1000) - 60,
  });
  const missingDigest = await sign(body, { omitDigest: true });
  const cases = [
    verifyLiveKitWebhook(Buffer.concat([body, Buffer.from(' ')]), token, key),
    verifyLiveKitWebhook(body, token, { ...key, apiKey: 'other-project' }),
    verifyLiveKitWebhook(body, token, {
      ...key,
      apiSecret: 'different-project-signing-secret-123456789',
    }),
    verifyLiveKitWebhook(body, expired, key),
    verifyLiveKitWebhook(body, missingDigest, key),
    verifyLiveKitWebhook(body, undefined, key),
  ];
  for (const result of await Promise.allSettled(cases)) {
    assert.equal(result.status, 'rejected');
    if (result.status === 'rejected') {
      assert.match(
        String(result.reason),
        // Only fixed words: never a key, header or payload.
        /^Error: LiveKit webhook verification failed: (?:Invalid webhook input|Missing body digest|Invalid body digest|signed with another API key|signature expired|signature not readable|signature does not match the API secret)$/,
      );
    }
  }
});

void test('valid signatures cannot bypass event envelope validation', async () => {
  for (const text of ['null', '[]', '{}', '{"id":"EV_1","event":1}']) {
    const bytes = Buffer.from(text);
    await assert.rejects(
      verifyLiveKitWebhook(bytes, await sign(bytes), key),
      /LiveKit webhook verification failed/,
    );
  }
});
