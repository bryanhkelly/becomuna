import {
  createCipheriv,
  createECDH,
  createHmac,
  createPrivateKey,
  randomBytes,
  sign,
  type KeyObject,
} from 'node:crypto';
import {
  requiredSettings,
  ServiceSettingsError,
} from '../../foundation/service-settings.js';

/**
 * Standard web push without a third-party service: VAPID (RFC 8292)
 * identifies this server to the browser's push service, and the message is
 * encrypted for the browser with aes128gcm (RFC 8291, RFC 8188). The push
 * service only relays ciphertext.
 */
export interface WebPushSettings {
  /** Uncompressed P-256 public key, base64url (65 bytes). Browsers subscribe with it. */
  publicKey: string;
  privateKey: KeyObject;
  /** `mailto:` or `https:` contact the push service may use. */
  subject: string;
}

export interface PushTarget {
  endpoint: string;
  /** Browser's P-256 public key, base64url. */
  p256dh: string;
  /** Browser's authentication secret, base64url. */
  auth: string;
}

export interface PushRequest {
  endpoint: string;
  headers: Record<string, string>;
  body: Buffer;
}

function base64url(value: Buffer): string {
  return value.toString('base64url');
}

function decode(value: string): Buffer {
  return Buffer.from(value.replace(/=+$/u, ''), 'base64url');
}

function hmac(key: Buffer, data: Buffer): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

/**
 * Reads BECOMUNA_VAPID_PUBLIC_KEY, BECOMUNA_VAPID_PRIVATE_KEY and
 * BECOMUNA_VAPID_SUBJECT. Push is off when none is set; setting only some,
 * or keys that do not form a P-256 pair, is a configuration error.
 */
export function webPushSettings(
  environment: Record<string, string | undefined>,
): WebPushSettings | undefined {
  const names = [
    'BECOMUNA_VAPID_PUBLIC_KEY',
    'BECOMUNA_VAPID_PRIVATE_KEY',
    'BECOMUNA_VAPID_SUBJECT',
  ] as const;
  if (names.every((name) => !environment[name]?.trim())) return undefined;
  const values = requiredSettings('Web push', environment, names);
  const publicKey = values.BECOMUNA_VAPID_PUBLIC_KEY.trim();
  const privateKey = values.BECOMUNA_VAPID_PRIVATE_KEY.trim();
  const subject = values.BECOMUNA_VAPID_SUBJECT.trim();
  if (!/^(mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/u.test(subject)) {
    throw new ServiceSettingsError(
      'BECOMUNA_VAPID_SUBJECT must be a mailto: or https: URL',
    );
  }
  const point = decode(publicKey);
  // A P-256 private key is a 32-byte scalar, but some encoders (Node's own
  // ECDH among them) drop its leading zero bytes; restore them.
  const encoded = decode(privateKey);
  const scalar =
    encoded.length > 0 && encoded.length <= 32
      ? Buffer.concat([Buffer.alloc(32 - encoded.length), encoded])
      : encoded;
  if (point.length !== 65 || point[0] !== 4 || scalar.length !== 32) {
    throw new ServiceSettingsError(
      'VAPID keys must be a base64url P-256 key pair',
    );
  }
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(scalar);
  if (!ecdh.getPublicKey().equals(point)) {
    throw new ServiceSettingsError(
      'BECOMUNA_VAPID_PUBLIC_KEY does not match the private key',
    );
  }
  return {
    publicKey: base64url(point),
    privateKey: createPrivateKey({
      key: {
        kty: 'EC',
        crv: 'P-256',
        d: base64url(scalar),
        x: base64url(point.subarray(1, 33)),
        y: base64url(point.subarray(33, 65)),
      },
      format: 'jwk',
    }),
    subject,
  };
}

/** A VAPID `Authorization` header value for one push service origin. */
export function vapidAuthorization(
  settings: WebPushSettings,
  endpoint: string,
  now: Date = new Date(),
): string {
  const audience = new URL(endpoint).origin;
  const header = base64url(
    Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })),
  );
  const claims = base64url(
    Buffer.from(
      JSON.stringify({
        aud: audience,
        // At most 24 hours ahead (RFC 8292 section 2); twelve leaves skew room.
        exp: Math.floor(now.getTime() / 1000) + 12 * 60 * 60,
        sub: settings.subject,
      }),
    ),
  );
  const unsigned = `${header}.${claims}`;
  const signature = sign('sha256', Buffer.from(unsigned), {
    key: settings.privateKey,
    dsaEncoding: 'ieee-p1363',
  });
  return `vapid t=${unsigned}.${base64url(signature)}, k=${settings.publicKey}`;
}

/**
 * Encrypts one message for a browser (RFC 8291) as a single aes128gcm
 * record. `salt` and `serverKey` are only for tests; each message otherwise
 * uses a fresh salt and key pair.
 */
export function encryptPushMessage(
  target: Pick<PushTarget, 'p256dh' | 'auth'>,
  plaintext: Buffer,
  fixed?: { salt: Buffer; serverPrivateKey: Buffer },
): Buffer {
  const browserKey = decode(target.p256dh);
  const authSecret = decode(target.auth);
  if (browserKey.length !== 65 || browserKey[0] !== 4) {
    throw new Error('Invalid browser push key');
  }
  if (authSecret.length !== 16) throw new Error('Invalid push auth secret');
  // 4096-byte records hold 4079 bytes of content after the delimiter and tag.
  if (plaintext.length > 3993) throw new Error('Push message is too long');
  const server = createECDH('prime256v1');
  if (fixed) server.setPrivateKey(fixed.serverPrivateKey);
  else server.generateKeys();
  const serverKey = server.getPublicKey();
  const shared = server.computeSecret(browserKey);
  const salt = fixed?.salt ?? randomBytes(16);
  const keyInfo = Buffer.concat([
    Buffer.from('WebPush: info\0'),
    browserKey,
    serverKey,
  ]);
  const ikm = hmac(
    hmac(authSecret, shared),
    Buffer.concat([keyInfo, Buffer.from([1])]),
  );
  const prk = hmac(salt, ikm);
  const contentKey = hmac(
    prk,
    Buffer.from('Content-Encoding: aes128gcm\0\x01'),
  ).subarray(0, 16);
  const nonce = hmac(
    prk,
    Buffer.from('Content-Encoding: nonce\0\x01'),
  ).subarray(0, 12);
  const cipher = createCipheriv('aes-128-gcm', contentKey, nonce);
  const ciphertext = Buffer.concat([
    cipher.update(Buffer.concat([plaintext, Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  const recordSize = Buffer.alloc(4);
  recordSize.writeUInt32BE(4096);
  return Buffer.concat([
    salt,
    recordSize,
    Buffer.from([serverKey.length]),
    serverKey,
    ciphertext,
  ]);
}

export interface PushMessageOptions {
  /** Seconds the push service may hold the message for an offline browser. */
  ttlSeconds: number;
  urgency: 'very-low' | 'low' | 'normal' | 'high';
  /** Replaces an undelivered message with the same topic (base64url, at most 32). */
  topic?: string;
}

/** The HTTP request that delivers one encrypted message to one browser. */
export function pushRequest(
  settings: WebPushSettings,
  target: PushTarget,
  payload: unknown,
  options: PushMessageOptions,
  now: Date = new Date(),
): PushRequest {
  const endpoint = new URL(target.endpoint);
  if (endpoint.protocol !== 'https:') {
    throw new Error('Push endpoints must use https');
  }
  if (
    options.topic !== undefined &&
    !/^[A-Za-z0-9_-]{1,32}$/u.test(options.topic)
  ) {
    throw new Error('Invalid push topic');
  }
  const body = encryptPushMessage(target, Buffer.from(JSON.stringify(payload)));
  return {
    endpoint: endpoint.toString(),
    body,
    headers: {
      Authorization: vapidAuthorization(settings, target.endpoint, now),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(Math.max(0, Math.floor(options.ttlSeconds))),
      Urgency: options.urgency,
      ...(options.topic ? { Topic: options.topic } : {}),
    },
  };
}

/** Hosts of the browsers' push services (Chrome, Firefox, Safari, Edge). */
const pushServiceHosts = [
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'web.push.apple.com',
  'push.apple.com',
  'notify.windows.com',
];

/**
 * Whether an endpoint belongs to a browser push service. The worker posts to
 * stored endpoints and records whether they answered, so any other address
 * would let a signed-in person probe hosts the worker can reach.
 */
export function isBrowserPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  if (url.port !== '' && url.port !== '443') return false;
  const host = url.hostname.toLowerCase();
  return pushServiceHosts.some(
    (allowed) => host === allowed || host.endsWith(`.${allowed}`),
  );
}

export type PushOutcome = 'accepted' | 'gone' | 'failed';

/** How a push service's answer is recorded (RFC 8030 section 5). */
export function pushOutcome(status: number): PushOutcome {
  if (status >= 200 && status < 300) return 'accepted';
  // The subscription expired or was removed: stop using it.
  if (status === 404 || status === 410) return 'gone';
  return 'failed';
}
