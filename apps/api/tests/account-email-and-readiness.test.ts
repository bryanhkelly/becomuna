import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import {
  migrationLedgerState,
  type Database,
  type Readiness,
} from '../src/foundation/database.js';
import {
  deliverCode,
  settleAccountEmails,
} from '../src/modules/identity/email-challenge.js';
import type { ChallengeDelivery } from '../src/foundation/email-delivery.js';

const config = loadConfig({
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: '3000',
  LOG_LEVEL: 'fatal',
});

const proof = {
  email: 'person@example.test',
  challengeId: '7d0f2c57-3f0b-4a39-9f6e-0c1b1d0b8a11',
  code: '12345678',
};

type Entry = { level: 'info' | 'warn'; details: object; message: string };

function recordingLog() {
  const entries: Entry[] = [];
  return {
    entries,
    log: {
      info: (details: object, message: string) =>
        entries.push({ level: 'info', details, message }),
      warn: (details: object, message: string) =>
        entries.push({ level: 'warn', details, message }),
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function delivery(
  send: ChallengeDelivery['provider']['send'],
  log?: ChallengeDelivery['log'],
): ChallengeDelivery {
  return {
    from: 'Becomuna <account@example.test>',
    key: 'k'.repeat(32),
    provider: { send },
    ...(log ? { log } : {}),
  };
}

void test('logs an accepted account email by challenge id, never the address or code', async () => {
  const { entries, log } = recordingLog();
  await deliverCode(
    delivery(() => Promise.resolve({ state: 'accepted' }), log),
    'reset',
    proof,
  );
  assert.deepEqual(entries, [
    {
      level: 'info',
      details: {
        challengeId: proof.challengeId,
        purpose: 'reset',
        state: 'accepted',
      },
      message: 'Account email accepted by the provider.',
    },
  ]);
  const logged = JSON.stringify(entries);
  assert.ok(!logged.includes(proof.email));
  assert.ok(!logged.includes(proof.code));
});

void test('warns when the provider rejects or fails an account email', async () => {
  const { entries, log } = recordingLog();
  await deliverCode(
    delivery(() => Promise.resolve({ state: 'rejected' }), log),
    'sign-in',
    proof,
  );
  await deliverCode(
    delivery(() => Promise.reject(new Error('network')), log),
    'reset',
    proof,
  );
  assert.deepEqual(
    entries.map((entry) => [entry.level, entry.details]),
    [
      [
        'warn',
        {
          challengeId: proof.challengeId,
          purpose: 'sign-in',
          state: 'rejected',
        },
      ],
      [
        'warn',
        { challengeId: proof.challengeId, purpose: 'reset', state: 'failed' },
      ],
    ],
  );
});

void test('settling waits for an in-flight account email and reports none left', async () => {
  const send = deferred<{ state: string }>();
  void deliverCode(
    delivery(() => send.promise, recordingLog().log),
    'reset',
    proof,
  );
  let settled = false;
  const settling = settleAccountEmails(5_000).then((left) => {
    settled = true;
    return left;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false);
  send.resolve({ state: 'accepted' });
  assert.equal(await settling, 0);
});

void test('settling stops waiting at its limit and reports what is still pending', async () => {
  const send = deferred<{ state: string }>();
  void deliverCode(
    delivery(() => send.promise, recordingLog().log),
    'reset',
    proof,
  );
  assert.equal(await settleAccountEmails(10), 1);
  send.resolve({ state: 'accepted' });
  assert.equal(await settleAccountEmails(1_000), 0);
});

void test('closing the API waits for an account email still being submitted', async () => {
  const app = await createApp(config);
  const send = deferred<{ state: string }>();
  void deliverCode(
    delivery(() => send.promise, recordingLog().log),
    'reset',
    proof,
  );
  let closed = false;
  const closing = app.close().then(() => {
    closed = true;
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(closed, false);
  send.resolve({ state: 'accepted' });
  await closing;
  assert.equal(closed, true);
});

void test('names catalog migrations the ledger lacks or records differently', () => {
  const pin = (version: string, hash = 'a', releaseFirst = false) => ({
    version,
    modelSha256: hash,
    schemaSha256: hash,
    ...(releaseFirst ? { releaseFirst: true } : {}),
  });
  const row = (version: string, hash = 'a') => ({
    version,
    model_sha256: hash,
    schema_sha256: hash,
  });
  assert.deepEqual(
    migrationLedgerState(
      [pin('0001-a'), pin('0002-b'), pin('0003-c', 'c'), pin('0004-d')],
      [row('0001-a'), row('0003-c', 'old')],
    ),
    { pending: ['0002-b', '0003-c', '0004-d'], awaiting: [] },
  );
  assert.deepEqual(migrationLedgerState([pin('0001-a')], [row('0001-a')]), {
    pending: [],
    awaiting: [],
  });
});

void test('lets release-first migrations trail the ledger and nothing else', () => {
  const pin = (version: string, hash = 'a', releaseFirst = false) => ({
    version,
    modelSha256: hash,
    schemaSha256: hash,
    ...(releaseFirst ? { releaseFirst: true } : {}),
  });
  const row = (version: string, hash = 'a') => ({
    version,
    model_sha256: hash,
    schema_sha256: hash,
  });
  // A trailing run of unrecorded release-first migrations awaits application.
  assert.deepEqual(
    migrationLedgerState(
      [pin('0001-a'), pin('0002-b', 'a', true), pin('0003-c', 'a', true)],
      [row('0001-a')],
    ),
    { pending: [], awaiting: ['0002-b', '0003-c'] },
  );
  // Once applied it must match like any other migration.
  assert.deepEqual(
    migrationLedgerState(
      [pin('0001-a'), pin('0002-b', 'a', true)],
      [row('0001-a'), row('0002-b', 'old')],
    ),
    { pending: ['0002-b'], awaiting: [] },
  );
  // A later recorded migration means the gap is not a release in progress.
  assert.deepEqual(
    migrationLedgerState(
      [pin('0001-a'), pin('0002-b', 'a', true), pin('0003-c')],
      [row('0001-a'), row('0003-c')],
    ),
    { pending: ['0002-b'], awaiting: [] },
  );
  // An unflagged migration after a release-first one still blocks.
  assert.deepEqual(
    migrationLedgerState(
      [pin('0001-a'), pin('0002-b', 'a', true), pin('0003-c')],
      [row('0001-a')],
    ),
    { pending: ['0002-b', '0003-c'], awaiting: [] },
  );
  // A missing earlier migration still blocks behind an awaited one.
  assert.deepEqual(
    migrationLedgerState(
      [pin('0001-a'), pin('0002-b'), pin('0003-c', 'a', true)],
      [row('0001-a')],
    ),
    { pending: ['0002-b'], awaiting: ['0003-c'] },
  );
});

void test('logs a readiness failure once per change and keeps the response generic', async () => {
  const states: Readiness[] = [
    {
      ok: false,
      reason: 'schema',
      pendingMigrations: ['0126-notification-quiet-hours'],
    },
    {
      ok: false,
      reason: 'schema',
      pendingMigrations: ['0126-notification-quiet-hours'],
    },
    { ok: true },
    { ok: true },
  ];
  const database: Database = {
    run: () => Promise.reject(new Error('unused')),
    readiness: () => Promise.resolve(states.shift() ?? { ok: true }),
    close: () => Promise.resolve(),
  };
  const app = await createApp(config, { database });
  const { entries, log } = recordingLog();
  app.log.info = ((details: object, message: string) =>
    log.info(details, message)) as unknown as typeof app.log.info;
  app.log.warn = ((details: object, message: string) =>
    log.warn(details, message)) as unknown as typeof app.log.warn;
  try {
    const statuses: number[] = [];
    for (let index = 0; index < 4; index += 1) {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/health/ready',
      });
      statuses.push(response.statusCode);
      assert.ok(!response.body.includes('0126'));
    }
    assert.deepEqual(statuses, [503, 503, 200, 200]);
    const readinessEntries = entries.filter((entry) =>
      entry.message.startsWith('Readiness'),
    );
    assert.deepEqual(readinessEntries, [
      {
        level: 'warn',
        details: {
          readiness: {
            ok: false,
            reason: 'schema',
            pendingMigrations: ['0126-notification-quiet-hours'],
          },
        },
        message: 'Readiness: unavailable.',
      },
      {
        level: 'info',
        details: { readiness: { ok: true } },
        message: 'Readiness: ready.',
      },
    ]);
  } finally {
    await app.close();
  }
});
