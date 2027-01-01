import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { createAskProviders } from '../src/ask-assistant.js';
import { loadConfig } from '../src/config.js';
import type { Database } from '../src/foundation/database.js';

const database: Database = {
  run: () => Promise.reject(new Error('unused')),
  readiness: () => Promise.resolve({ ok: true }),
  close: () => Promise.resolve(),
};
const secret = 'value-that-must-not-be-logged';
const r2 = {
  R2_ACCOUNT_ID: 'a'.repeat(32),
  R2_BUCKET: 'private-files',
  R2_ACCESS_KEY_ID: 'synthetic-key',
  R2_SECRET_ACCESS_KEY: secret,
  R2_NAMESPACE: 'isolated-test',
};
const liveKit = {
  LIVEKIT_URL: 'wss://media.test.invalid',
  LIVEKIT_API_KEY: 'synthetic-key',
  LIVEKIT_API_SECRET: `${secret}-${'x'.repeat(8)}`,
};

/** Every setting of an optional service. */
const settings = [
  ...Object.keys(r2),
  ...Object.keys(liveKit),
  'R2_SESSION_TOKEN',
  'FILE_STORAGE_PROVIDER',
  'FILE_SCANNER_PROVIDER',
  'FILE_SCANNER_SKIP',
  'CLAMAV_HOST',
  'CLAMAV_PORT',
  'CLAMAV_TLS',
  'CLAMAV_TIMEOUT_MS',
  'RECORDING_R2_ACCOUNT_ID',
  'RECORDING_R2_BUCKET',
  'RECORDING_R2_ACCESS_KEY_ID',
  'RECORDING_R2_SECRET_ACCESS_KEY',
  'AI_PROVIDER',
  'GLOO_API_KEY',
  'GLOO_MODEL',
  'OPENAI_API_KEY',
  'OPENAI_MODEL',
  'ANTHROPIC_API_KEY',
  'EMAIL_PROVIDER',
  'RESEND_API_KEY',
  'AUTH_EMAIL_FROM',
  'AUTH_EMAIL_CODE_SECRET',
  'BECOMUNA_RESEND_WEBHOOK_ENABLED',
  'RESEND_WEBHOOK_SECRET',
  'BECOMUNA_COMMUNICATIONS_WORKER_ENABLED',
  'COMMUNICATIONS_WORKER_DATABASE_URL',
  'COMMUNICATIONS_WORKER_DATABASE_NAME',
  'COMMUNICATIONS_NOTIFICATION_SENDER',
  'BECOMUNA_WEB_ORIGIN',
  'PAYMENT_PROVIDER',
  'STRIPE_API_KEY',
  'STRIPE_SUCCESS_URL',
  'STRIPE_CANCEL_URL',
  'STRIPE_CONNECTED_ACCOUNT',
  'STRIPE_AUTOMATIC_TAX',
  'STRIPE_REQUIRE_TERMS',
  'STRIPE_CONNECT_RETURN_URL',
  'PAYMENT_PLATFORM_FEE_BPS',
  'BECOMUNA_PAYMENT_WEBHOOK_ENABLED',
  'STRIPE_WEBHOOK_SECRET',
  'PAYMENT_MERCHANT_ORGANIZATION_ID',
  'PAYMENT_WORKER_DATABASE_URL',
  'PAYMENT_WORKER_DATABASE_NAME',
  'RESOURCE_ACCESS_KEY_ID',
  'RESOURCE_ACCESS_ENCRYPTION_KEY',
  'RESOURCE_ACCESS_FINGERPRINT_KEY',
  'BECOMUNA_VAPID_PUBLIC_KEY',
  'BECOMUNA_VAPID_PRIVATE_KEY',
  'BECOMUNA_VAPID_SUBJECT',
  'BECOMUNA_BADGE_SIGNING_KEYS',
  'BECOMUNA_API_ORIGIN',
  'DOMAIN_PROVIDER',
  'CLOUDFLARE_DOMAIN_API_TOKEN',
  'CLOUDFLARE_DOMAIN_ZONE_ID',
  'CLOUDFLARE_DOMAIN_TARGET',
];

/** Starts the server with only these optional settings, the rest blank, and
 * returns what readiness says and every line it logged. */
async function start(environment: Record<string, string>) {
  const saved = settings.map((name) => [name, process.env[name]] as const);
  const lines: string[] = [];
  try {
    for (const name of settings) process.env[name] = environment[name] ?? '';
    const app = await createApp(
      loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'error', ...environment }),
      { database, logStream: { write: (line) => void lines.push(line) } },
    );
    const ready = await app.inject({ url: '/api/v1/health/ready' });
    const ask = createAskProviders();
    const connected = ask
      .list()
      .filter((entry) => entry.connected)
      .map((entry) => entry.provider);
    await app.close();
    assert.equal(ready.statusCode, 200);
    const body: {
      status: string;
      dependencies: { name: string; state: string }[];
    } = ready.json();
    assert.equal(body.status, 'ready');
    assert.ok(!ready.body.includes(secret));
    return {
      connected,
      log: lines.join(''),
      states: new Map(body.dependencies.map((item) => [item.name, item.state])),
    };
  } finally {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

const optional = [
  'native_media',
  'file_storage',
  'file_scanner',
  'meeting_recording',
  'email',
  'email_receipts',
  'web_push',
  'ai_assistant',
  'payments',
  'payment_webhook',
  'open_badges',
  'site_domains',
  'resource_access',
];

void test('a form filled with blanks starts the server with every optional service off', async () => {
  const { log, states } = await start({});
  for (const name of optional) assert.equal(states.get(name), 'not_configured');
  assert.equal(log, '');
});

void test('blank required-looking defaults do not stop the server', () => {
  const config = loadConfig({
    NODE_ENV: 'test',
    HOST: '',
    PORT: '',
    LOG_LEVEL: ' ',
    RUNTIME_ROLE: '',
    APP_ROLE: '',
    DB_POOL_MAX: '',
  });
  assert.equal(config.PORT, 3000);
  assert.equal(config.RUNTIME_ROLE, 'becomuna_api_runtime');
});

void test('incomplete services are off alone, and the log names what is missing', async () => {
  const groups: {
    environment: Record<string, string>;
    missing: Record<string, string[]>;
  }[] = [
    {
      environment: {
        R2_BUCKET: 'private-files',
        R2_SECRET_ACCESS_KEY: secret,
        LIVEKIT_API_SECRET: secret,
        GLOO_API_KEY: secret,
        EMAIL_PROVIDER: 'resend',
        BECOMUNA_RESEND_WEBHOOK_ENABLED: '1',
        RESEND_WEBHOOK_SECRET: secret,
        BECOMUNA_VAPID_PRIVATE_KEY: secret,
        STRIPE_API_KEY: secret,
        BECOMUNA_PAYMENT_WEBHOOK_ENABLED: '1',
        STRIPE_WEBHOOK_SECRET: secret,
        CLOUDFLARE_DOMAIN_API_TOKEN: secret,
        RESOURCE_ACCESS_ENCRYPTION_KEY: secret,
      },
      missing: {
        file_storage: ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_NAMESPACE'],
        native_media: ['LIVEKIT_URL', 'LIVEKIT_API_KEY'],
        ai_assistant: ['GLOO_MODEL'],
        email: ['RESEND_API_KEY'],
        email_receipts: [
          'BECOMUNA_COMMUNICATIONS_WORKER_ENABLED',
          'COMMUNICATIONS_WORKER_DATABASE_URL',
          'COMMUNICATIONS_WORKER_DATABASE_NAME',
        ],
        web_push: ['BECOMUNA_VAPID_PUBLIC_KEY', 'BECOMUNA_VAPID_SUBJECT'],
        payments: ['STRIPE_SUCCESS_URL', 'STRIPE_CANCEL_URL'],
        payment_webhook: [
          'PAYMENT_MERCHANT_ORGANIZATION_ID',
          'PAYMENT_WORKER_DATABASE_URL',
          'PAYMENT_WORKER_DATABASE_NAME',
        ],
        site_domains: ['CLOUDFLARE_DOMAIN_ZONE_ID', 'CLOUDFLARE_DOMAIN_TARGET'],
        resource_access: [
          'RESOURCE_ACCESS_KEY_ID',
          'RESOURCE_ACCESS_FINGERPRINT_KEY',
        ],
      },
    },
    // Video stays on without recording, and files are stored but not
    // accepted without the scanner.
    {
      environment: {
        ...r2,
        ...liveKit,
        FILE_SCANNER_PROVIDER: 'clamav',
        RECORDING_R2_BUCKET: 'recordings',
        RECORDING_R2_SECRET_ACCESS_KEY: secret,
      },
      missing: {
        file_scanner: ['CLAMAV_HOST'],
        meeting_recording: [
          'RECORDING_R2_ACCOUNT_ID',
          'RECORDING_R2_ACCESS_KEY_ID',
        ],
      },
    },
  ];
  for (const { environment, missing } of groups) {
    const { log, states } = await start(environment);
    const reported = log
      .split('\n')
      .filter(Boolean)
      .map(
        (line) => JSON.parse(line) as { service?: string; missing?: string[] },
      )
      .filter((line) => line.service);
    assert.deepEqual(
      Object.fromEntries(reported.map((line) => [line.service, line.missing])),
      missing,
    );
    assert.ok(!log.includes(secret));
    assert.deepEqual(
      optional.filter((name) => states.get(name) === 'unavailable').sort(),
      Object.keys(missing).sort(),
    );
    for (const name of optional) {
      if (name === 'file_storage' || name === 'native_media')
        assert.equal(
          states.get(name),
          missing[name] ? 'unavailable' : 'configured',
        );
    }
  }
});

void test('malformed values are reported without repeating them', async () => {
  const { log, states } = await start({
    ...r2,
    ...liveKit,
    R2_ACCOUNT_ID: secret,
    LIVEKIT_URL: `https://${secret}/`,
    PAYMENT_PROVIDER: secret,
    ...vapid(`mailto ${secret}`),
    BECOMUNA_BADGE_SIGNING_KEYS: `-----BEGIN PRIVATE KEY-----\n${secret}\n-----END PRIVATE KEY-----`,
    BECOMUNA_API_ORIGIN: 'https://api.example.test',
  });
  for (const service of [
    'file_storage',
    'native_media',
    'payments',
    'web_push',
    'open_badges',
  ]) {
    assert.equal(states.get(service), 'unavailable', service);
    assert.ok(log.includes(`"${service}"`), service);
  }
  assert.ok(!log.includes(secret));
});

function vapid(subject: string): Record<string, string> {
  return {
    BECOMUNA_VAPID_PUBLIC_KEY: 'B'.repeat(87),
    BECOMUNA_VAPID_PRIVATE_KEY: 'B'.repeat(43),
    BECOMUNA_VAPID_SUBJECT: subject,
  };
}

void test('a provider key without a model leaves Ask connected', async () => {
  for (const [name, provider] of [
    ['GLOO_API_KEY', 'gloo'],
    ['OPENAI_API_KEY', 'openai'],
  ] as const) {
    const { connected, states } = await start({ [name]: 'synthetic-key' });
    assert.deepEqual(connected, [provider]);
    assert.equal(states.get('ai_assistant'), 'unavailable');
  }
});

void test('a broken scanner is off, never skipped; only the switch skips', async () => {
  const broken = { ...r2, CLAMAV_HOST: 'clamd.internal' };
  assert.equal((await start(broken)).states.get('file_scanner'), 'unavailable');
  assert.equal(
    (await start({ ...broken, FILE_SCANNER_SKIP: '1' })).states.get(
      'file_scanner',
    ),
    'unavailable',
  );
  assert.equal(
    (await start({ ...r2, FILE_SCANNER_SKIP: '1' })).states.get('file_scanner'),
    'skipped',
  );
});
