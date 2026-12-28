import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { test } from 'node:test';
import { loadConfig } from '../src/config.js';
import type { DispatchPassResult } from '../src/modules/communications/dispatch-pass.js';
import {
  apiEmailSettings,
  startEmailLoop,
} from '../src/modules/communications/email-loop.js';

const deployed = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://runtime@localhost/becomuna_test',
  CORS_ORIGINS: 'http://localhost:5173, https://app.example.test',
  RESEND_API_KEY: 'test-key',
  AUTH_EMAIL_FROM: 'Becomuna <hello@example.test>',
  RENDER_EXTERNAL_URL: 'https://api.example.test',
};
const settings = (environment: NodeJS.ProcessEnv) =>
  apiEmailSettings(loadConfig(environment), environment);

void test('a deployed API sends queued email with the settings it already has', () => {
  const result = settings(deployed);
  assert.ok('options' in result);
  assert.equal(result.options.origin, 'https://app.example.test');
  assert.equal(result.options.unsubscribeOrigin, 'https://api.example.test');
  assert.deepEqual(result.options.notifications, {
    sender: 'Becomuna <hello@example.test>',
    origin: 'https://app.example.test',
    unsubscribeOrigin: 'https://api.example.test',
  });

  const explicit = settings({
    ...deployed,
    BECOMUNA_WEB_ORIGIN: 'https://web.example.test',
    COMMUNICATIONS_NOTIFICATION_SENDER: 'notices@example.test',
  });
  assert.ok('options' in explicit);
  assert.equal(explicit.options.origin, 'https://web.example.test');
  assert.equal(explicit.options.notifications?.sender, 'notices@example.test');
});

void test('it stays off when told to, in development and without email', () => {
  for (const environment of [
    { ...deployed, BECOMUNA_EMAIL_DISPATCH: 'off' },
    { ...deployed, NODE_ENV: 'development' },
    { ...deployed, RESEND_API_KEY: undefined },
  ]) {
    const result = settings(environment);
    assert.ok('off' in result);
    assert.equal(result.problem, false);
  }
  const incomplete = settings({ ...deployed, AUTH_EMAIL_FROM: undefined });
  assert.ok('off' in incomplete);
  assert.equal(incomplete.problem, true);
});

const none = {
  claimed: 0,
  skipped: 0,
  attempted: 0,
  accepted: 0,
  rejected: 0,
  unconfirmed: 0,
  unrecorded: 0,
  stopped: false,
};
const quiet: DispatchPassResult = {
  safeguardingOverdue: 0,
  careOverdue: 0,
  reminders: 0,
  campaigns: none,
  notifications: none,
  digestsAssembled: 0,
  digests: none,
  guestInvitations: none,
  pushes: null,
};
const timing = { afterChange: 5, gap: 5, retry: 40, idle: 60_000 };
const silent = { info: () => undefined, warn: () => undefined };

void test('a change starts one pass, and one during a pass starts another', async () => {
  let passes = 0;
  let active = 0;
  const loop = startEmailLoop(
    async () => {
      passes += 1;
      active += 1;
      assert.equal(active, 1);
      await wait(30);
      active -= 1;
      return quiet;
    },
    silent,
    timing,
  );
  await wait(20);
  assert.equal(passes, 1);
  loop.wake();
  loop.wake();
  await wait(100);
  assert.equal(passes, 2);
  loop.wake();
  await wait(60);
  assert.equal(passes, 3);
  await loop.stop();
});

void test('a failing pass is retried and reported once', async () => {
  let passes = 0;
  const warnings: string[] = [];
  const loop = startEmailLoop(
    () => {
      passes += 1;
      return Promise.reject(new Error('unavailable'));
    },
    { ...silent, warn: (_details, message) => warnings.push(message) },
    timing,
  );
  await wait(200);
  assert.ok(passes >= 2);
  assert.equal(warnings.length, 1);
  await loop.stop();
});

void test('stopping waits for the pass, tells it, and starts no other', async () => {
  let passes = 0;
  let told = false;
  const loop = startEmailLoop(
    async (stopping) => {
      passes += 1;
      await wait(40);
      told = stopping();
      return quiet;
    },
    silent,
    timing,
  );
  await wait(20);
  loop.wake();
  await loop.stop();
  assert.equal(told, true);
  await wait(60);
  assert.equal(passes, 1);
});
