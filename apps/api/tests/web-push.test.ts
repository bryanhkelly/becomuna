import assert from 'node:assert/strict';
import {
  createDecipheriv,
  createECDH,
  createHmac,
  createPublicKey,
  randomBytes,
  verify,
} from 'node:crypto';
import test from 'node:test';
import type { Database } from '../src/foundation/database.js';
import {
  dispatchNotificationPushes,
  fetchPushTransport,
  pushDestination,
  pushPayload,
} from '../src/modules/communications/notification-push-dispatch.js';
import {
  encryptPushMessage,
  isBrowserPushEndpoint,
  pushOutcome,
  pushRequest,
  vapidAuthorization,
  webPushSettings,
} from '../src/modules/communications/web-push.js';

function vapidPair() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    publicKey: ecdh.getPublicKey().toString('base64url'),
    privateKey: ecdh.getPrivateKey().toString('base64url'),
  };
}

function browser() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    ecdh,
    target: {
      endpoint: 'https://push.example.test/send/abc',
      p256dh: ecdh.getPublicKey().toString('base64url'),
      auth: auth.toString('base64url'),
    },
    auth,
  };
}

const hmac = (key: Buffer, data: Buffer) =>
  createHmac('sha256', key).update(data).digest();

/** The browser's side of RFC 8291, written from the specification. */
function decrypt(
  body: Buffer,
  receiver: ReturnType<typeof browser>,
): { plaintext: Buffer; recordSize: number } {
  const salt = body.subarray(0, 16);
  const recordSize = body.readUInt32BE(16);
  const keyLength = body[20] ?? 0;
  const senderKey = body.subarray(21, 21 + keyLength);
  const ciphertext = body.subarray(21 + keyLength);
  const shared = receiver.ecdh.computeSecret(senderKey);
  const prkKey = hmac(receiver.auth, shared);
  const keyInfo = Buffer.concat([
    Buffer.from('WebPush: info', 'ascii'),
    Buffer.from([0]),
    receiver.ecdh.getPublicKey(),
    senderKey,
  ]);
  const ikm = hmac(prkKey, Buffer.concat([keyInfo, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(
    prk,
    Buffer.concat([
      Buffer.from('Content-Encoding: aes128gcm', 'ascii'),
      Buffer.from([0, 1]),
    ]),
  ).subarray(0, 16);
  const nonce = hmac(
    prk,
    Buffer.concat([
      Buffer.from('Content-Encoding: nonce', 'ascii'),
      Buffer.from([0, 1]),
    ]),
  ).subarray(0, 12);
  const decipher = createDecipheriv('aes-128-gcm', cek, nonce);
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const padded = Buffer.concat([
    decipher.update(ciphertext.subarray(0, ciphertext.length - 16)),
    decipher.final(),
  ]);
  // The last record ends with the 0x02 delimiter.
  assert.equal(padded[padded.length - 1], 2);
  return { plaintext: padded.subarray(0, padded.length - 1), recordSize };
}

void test('VAPID settings are all or nothing and must form a key pair', () => {
  assert.equal(webPushSettings({}), undefined);
  const pair = vapidPair();
  const settings = webPushSettings({
    BECOMUNA_VAPID_PUBLIC_KEY: pair.publicKey,
    BECOMUNA_VAPID_PRIVATE_KEY: pair.privateKey,
    BECOMUNA_VAPID_SUBJECT: 'mailto:notifications@example.org',
  });
  assert.equal(settings?.publicKey, pair.publicKey);
  assert.throws(() =>
    webPushSettings({ BECOMUNA_VAPID_PUBLIC_KEY: pair.publicKey }),
  );
  assert.throws(() =>
    webPushSettings({
      BECOMUNA_VAPID_PUBLIC_KEY: vapidPair().publicKey,
      BECOMUNA_VAPID_PRIVATE_KEY: pair.privateKey,
      BECOMUNA_VAPID_SUBJECT: 'mailto:notifications@example.org',
    }),
  );
  assert.throws(() =>
    webPushSettings({
      BECOMUNA_VAPID_PUBLIC_KEY: pair.publicKey,
      BECOMUNA_VAPID_PRIVATE_KEY: pair.privateKey,
      BECOMUNA_VAPID_SUBJECT: 'notifications@example.org',
    }),
  );
});

void test('a VAPID private key may omit its leading zero bytes', () => {
  // About one generated key in 256 has a leading zero byte, which Node's
  // ECDH drops when exporting it; such a key must still be accepted.
  const scalar = Buffer.concat([Buffer.alloc(1), Buffer.alloc(31, 7)]);
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(scalar);
  const exported = ecdh.getPrivateKey();
  assert.equal(exported.length, 31);
  const publicKey = ecdh.getPublicKey().toString('base64url');
  for (const privateKey of [
    exported.toString('base64url'),
    scalar.toString('base64url'),
  ]) {
    const settings = webPushSettings({
      BECOMUNA_VAPID_PUBLIC_KEY: publicKey,
      BECOMUNA_VAPID_PRIVATE_KEY: privateKey,
      BECOMUNA_VAPID_SUBJECT: 'mailto:notifications@example.org',
    });
    assert.equal(settings?.publicKey, publicKey);
  }
  assert.throws(() =>
    webPushSettings({
      BECOMUNA_VAPID_PUBLIC_KEY: publicKey,
      BECOMUNA_VAPID_PRIVATE_KEY: Buffer.alloc(33, 7).toString('base64url'),
      BECOMUNA_VAPID_SUBJECT: 'mailto:notifications@example.org',
    }),
  );
});

void test('the VAPID token is an ES256 JWT for the push service origin', () => {
  const pair = vapidPair();
  const settings = webPushSettings({
    BECOMUNA_VAPID_PUBLIC_KEY: pair.publicKey,
    BECOMUNA_VAPID_PRIVATE_KEY: pair.privateKey,
    BECOMUNA_VAPID_SUBJECT: 'https://becomuna.example',
  });
  assert.ok(settings);
  const now = new Date('2026-12-18T12:00:00Z');
  const header = vapidAuthorization(
    settings,
    'https://fcm.googleapis.com/fcm/send/xyz',
    now,
  );
  const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/u.exec(header);
  assert.ok(match);
  const [, head = '', claims = '', signature = '', key] = match;
  assert.equal(key, pair.publicKey);
  assert.deepEqual(JSON.parse(Buffer.from(head, 'base64url').toString()), {
    typ: 'JWT',
    alg: 'ES256',
  });
  const body = JSON.parse(Buffer.from(claims, 'base64url').toString()) as {
    aud: string;
    exp: number;
    sub: string;
  };
  assert.equal(body.aud, 'https://fcm.googleapis.com');
  assert.equal(body.sub, 'https://becomuna.example');
  assert.ok(body.exp - now.getTime() / 1000 <= 24 * 60 * 60);
  const point = Buffer.from(pair.publicKey, 'base64url');
  const publicKey = createPublicKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: point.subarray(1, 33).toString('base64url'),
      y: point.subarray(33).toString('base64url'),
    },
    format: 'jwk',
  });
  assert.ok(
    verify(
      'sha256',
      Buffer.from(`${head}.${claims}`),
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature, 'base64url'),
    ),
  );
});

void test('a push message decrypts for the browser it was encrypted for', () => {
  const receiver = browser();
  const message = Buffer.from(JSON.stringify({ title: 'Missing work' }));
  const body = encryptPushMessage(receiver.target, message);
  const { plaintext, recordSize } = decrypt(body, receiver);
  assert.equal(recordSize, 4096);
  assert.deepEqual(plaintext, message);
  // Each message has a fresh salt and key, so equal messages differ.
  assert.notDeepEqual(encryptPushMessage(receiver.target, message), body);
  // Another browser cannot read it.
  assert.throws(() => decrypt(body, { ...browser(), auth: receiver.auth }));
  assert.throws(() =>
    encryptPushMessage(receiver.target, Buffer.alloc(4000, 1)),
  );
});

void test('a push request carries VAPID, encryption, TTL, urgency and topic', () => {
  const pair = vapidPair();
  const settings = webPushSettings({
    BECOMUNA_VAPID_PUBLIC_KEY: pair.publicKey,
    BECOMUNA_VAPID_PRIVATE_KEY: pair.privateKey,
    BECOMUNA_VAPID_SUBJECT: 'mailto:notifications@example.org',
  });
  assert.ok(settings);
  const receiver = browser();
  const request = pushRequest(
    settings,
    receiver.target,
    { title: 'Urgent notice' },
    {
      ttlSeconds: 86400,
      urgency: 'high',
      topic: 'abcdef0123456789abcdef0123456789',
    },
  );
  assert.equal(request.endpoint, receiver.target.endpoint);
  assert.equal(request.headers['Content-Encoding'], 'aes128gcm');
  assert.equal(request.headers['TTL'], '86400');
  assert.equal(request.headers['Urgency'], 'high');
  assert.equal(request.headers['Topic'], 'abcdef0123456789abcdef0123456789');
  assert.match(request.headers['Authorization'] ?? '', /^vapid t=.+, k=/u);
  assert.deepEqual(
    JSON.parse(decrypt(request.body, receiver).plaintext.toString()),
    { title: 'Urgent notice' },
  );
  assert.throws(() =>
    pushRequest(
      settings,
      { ...receiver.target, endpoint: 'http://push.example.test/x' },
      {},
      { ttlSeconds: 60, urgency: 'low' },
    ),
  );
  assert.throws(() =>
    pushRequest(
      settings,
      receiver.target,
      {},
      {
        ttlSeconds: 60,
        urgency: 'low',
        topic: 'not a topic',
      },
    ),
  );
});

void test('push service answers map to accepted, gone or failed', () => {
  assert.equal(pushOutcome(201), 'accepted');
  assert.equal(pushOutcome(202), 'accepted');
  assert.equal(pushOutcome(404), 'gone');
  assert.equal(pushOutcome(410), 'gone');
  assert.equal(pushOutcome(413), 'failed');
  assert.equal(pushOutcome(429), 'failed');
  assert.equal(pushOutcome(503), 'failed');
});

void test('a push shows the stored title and opens an in-app route', () => {
  assert.equal(
    pushDestination({ source: 'organization_alert', alertId: 'a/b' }),
    '/alerts/a%2Fb',
  );
  assert.equal(
    pushDestination({ source: 'class_announcement', classId: 'c1' }),
    '/classes/c1/announcements',
  );
  assert.equal(pushDestination({ source: 'grade' }), '/notifications');
  assert.equal(
    pushDestination({ source: 'private_message', threadId: 't1' }),
    '/messages?thread=t1',
  );
  assert.equal(
    pushDestination({ source: 'safety_alert_reply', threadId: 't1' }),
    '/notifications',
  );
  assert.equal(
    pushPayload({
      notificationId: 'n1',
      messageClass: 'activity',
      title: 'New message from Theo Marsh',
      payload: {},
      preview: 'Red clay',
    }).body,
    'Red clay',
  );
  assert.deepEqual(
    pushPayload({
      notificationId: 'n1',
      messageClass: 'action_required',
      title: 'Missing work',
      payload: { source: 'grade', points: 3 },
    }),
    {
      notificationId: 'n1',
      title: 'Missing work',
      body: 'Open Becomuna to see what needs your attention.',
      url: '/notifications',
      tag: 'n1',
    },
  );
});

function fakeDatabase(options: { failOutcome?: boolean } = {}) {
  const receiver = browser();
  const queue = ['d1', 'd2'];
  const recorded: { delivery: string; results: unknown }[] = [];
  const database = {
    run: async (_options: unknown, work: (sql: unknown) => Promise<unknown>) =>
      work({
        query: async (text: string, values: unknown[]) => {
          await Promise.resolve();
          if (text.includes('claim_notification_push')) {
            const delivery = queue.shift();
            return {
              rows: delivery
                ? [{ delivery_id: delivery, claim_id: `claim-${delivery}` }]
                : [],
            };
          }
          if (text.includes('notification_push_message')) {
            // d2 was read in the app: the database closes it.
            if (values[0] === 'd2') return { rows: [] };
            return {
              rows: [
                {
                  notification_id: '11111111-2222-4333-8444-555555555555',
                  kind: 'academic',
                  payload: { source: 'grade' },
                  message_class: 'action_required',
                  title: 'Missing work',
                  preview: 'Red clay',
                  urgency: 'normal',
                  ttl_seconds: 14400,
                  subscriptions: [
                    { subscriptionId: 's1', ...receiver.target },
                    {
                      subscriptionId: 's2',
                      ...receiver.target,
                      endpoint: 'https://push.example.test/send/gone',
                    },
                  ],
                },
              ],
            };
          }
          if (text.includes('record_notification_push_outcome')) {
            if (options.failOutcome) throw new Error('database unavailable');
            recorded.push({
              delivery: values[0] as string,
              results: JSON.parse(values[2] as string),
            });
            return { rows: [{ state: 'sent' }] };
          }
          throw new Error(`unexpected query ${text}`);
        },
      }),
  } as unknown as Database;
  return { database, receiver, recorded };
}

void test('the push pass sends to every browser and records each answer', async () => {
  const pair = vapidPair();
  const settings = webPushSettings({
    BECOMUNA_VAPID_PUBLIC_KEY: pair.publicKey,
    BECOMUNA_VAPID_PRIVATE_KEY: pair.privateKey,
    BECOMUNA_VAPID_SUBJECT: 'mailto:notifications@example.org',
  });
  assert.ok(settings);
  const { database, receiver, recorded } = fakeDatabase();
  const sent: string[] = [];
  const result = await dispatchNotificationPushes(
    database,
    settings,
    10,
    async (request) => {
      await Promise.resolve();
      sent.push(request.endpoint);
      if (request.endpoint.endsWith('/gone')) return 410;
      assert.equal(
        request.headers['Topic'],
        '11111111222243338444555555555555',
      );
      const payload = JSON.parse(
        decrypt(request.body, receiver).plaintext.toString(),
      ) as {
        title: string;
        body: string;
        url: string;
      };
      assert.equal(payload.title, 'Missing work');
      assert.equal(payload.body, 'Red clay');
      assert.equal(payload.url, '/notifications');
      return 201;
    },
  );
  assert.deepEqual(result, {
    claimed: 2,
    sent: 1,
    retried: 0,
    failed: 0,
    closed: 1,
    unrecorded: 0,
    stopped: false,
  });
  assert.equal(sent.length, 2);
  assert.deepEqual(recorded, [
    {
      delivery: 'd1',
      results: [
        { subscriptionId: 's1', outcome: 'accepted', status: 201 },
        { subscriptionId: 's2', outcome: 'gone', status: 410 },
      ],
    },
  ]);
});

void test('a transport error is a failed answer; an unrecorded outcome stops the pass', async () => {
  const pair = vapidPair();
  const settings = webPushSettings({
    BECOMUNA_VAPID_PUBLIC_KEY: pair.publicKey,
    BECOMUNA_VAPID_PRIVATE_KEY: pair.privateKey,
    BECOMUNA_VAPID_SUBJECT: 'mailto:notifications@example.org',
  });
  assert.ok(settings);
  const { database } = fakeDatabase({ failOutcome: true });
  const result = await dispatchNotificationPushes(database, settings, 10, () =>
    Promise.reject(new Error('network down')),
  );
  assert.equal(result.claimed, 1);
  assert.equal(result.unrecorded, 1);
  assert.equal(result.stopped, true);
});

void test('accepts only browser push service endpoints', () => {
  for (const endpoint of [
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/QH4',
    'https://db5p.notify.windows.com/w/?token=abc',
  ]) {
    assert.equal(isBrowserPushEndpoint(endpoint), true, endpoint);
  }
  for (const endpoint of [
    'https://push.example.test/send/abc',
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com:8443/fcm/send/abc',
    'https://fcm.googleapis.com.attacker.test/x',
    'https://notfcm.googleapis.com/x',
    'https://user@fcm.googleapis.com/x',
    'https://10.0.0.5/x',
    'not a url',
  ]) {
    assert.equal(isBrowserPushEndpoint(endpoint), false, endpoint);
  }
});

void test('never posts to a stored endpoint outside the push services', async () => {
  assert.equal(
    await fetchPushTransport({
      endpoint: 'https://127.0.0.1:9/internal',
      headers: {},
      body: new Uint8Array(),
    } as unknown as Parameters<typeof fetchPushTransport>[0]),
    410,
  );
});
