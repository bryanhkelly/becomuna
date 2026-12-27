import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createApp,
  deployedRevision,
  emailCodeConfigurationProblem,
  urlForLog,
} from '../src/app.js';
import { loadConfig } from '../src/config.js';

const config = loadConfig({
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: '3000',
  LOG_LEVEL: 'fatal',
});

void test('reports liveness and preserves a valid correlation ID', async () => {
  const app = await createApp(config);

  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/health/live',
    headers: { 'x-request-id': 'setup-smoke-1' },
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { status: 'ok' });
  assert.equal(response.headers['x-request-id'], 'setup-smoke-1');
  await app.close();
});

void test('reports the deployed revision only when the host gives a valid one', () => {
  const sha = 'a'.repeat(40);
  assert.equal(deployedRevision({ RENDER_GIT_COMMIT: sha }), sha);
  assert.equal(
    deployedRevision({
      BECOMUNA_REVISION: 'B'.repeat(40),
      RENDER_GIT_COMMIT: sha,
    }),
    'b'.repeat(40),
  );
  assert.equal(deployedRevision({ RENDER_GIT_COMMIT: 'main' }), undefined);
  assert.equal(deployedRevision({}), undefined);
});

void test('reports readiness as unavailable until database and identity are configured', async () => {
  const app = await createApp(config);

  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/health/ready',
  });

  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.json(), {
    status: 'unavailable',
    dependencies: [
      { name: 'database', state: 'unavailable' },
      { name: 'identity', state: 'unavailable' },
    ],
  });
  assert.match(String(response.headers['x-request-id']), /^[0-9a-f-]{36}$/);
  await app.close();
});

void test('allows scoped browser mutations and purpose-bound preview headers', async () => {
  const origin = 'https://app.example.test';
  const app = await createApp({ ...config, CORS_ORIGINS: origin });
  try {
    const response = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/public/website-preview',
      headers: {
        origin,
        'access-control-request-method': 'PUT',
        'access-control-request-headers':
          'authorization,x-becomuna-preview-token',
      },
    });
    assert.equal(response.statusCode, 204);
    assert.equal(response.headers['access-control-allow-origin'], origin);
    assert.match(
      String(response.headers['access-control-allow-methods']),
      /\bPUT\b/,
    );
    assert.match(
      String(response.headers['access-control-allow-headers']),
      /x-becomuna-preview-token/i,
    );
  } finally {
    await app.close();
  }
});

void test('account recovery preflight allows only the configured browser origin', async () => {
  const origin = 'https://app.example.test';
  const app = await createApp({ ...config, CORS_ORIGINS: origin });
  try {
    for (const browserOrigin of [origin, 'https://untrusted.example.test']) {
      const response = await app.inject({
        method: 'OPTIONS',
        url: '/api/v1/auth/email-codes',
        headers: {
          origin: browserOrigin,
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'content-type',
        },
      });
      if (browserOrigin === origin) {
        assert.equal(response.statusCode, 204);
        assert.equal(response.headers['access-control-allow-origin'], origin);
        assert.match(
          String(response.headers['access-control-allow-methods']),
          /\bPOST\b/,
        );
        assert.match(
          String(response.headers['access-control-allow-headers']),
          /content-type/i,
        );
      } else {
        assert.equal(
          response.headers['access-control-allow-origin'],
          undefined,
        );
      }
    }
  } finally {
    await app.close();
  }
});

void test('request logs leave out secret links', () => {
  const token = 'a'.repeat(43);
  assert.equal(
    urlForLog(`/api/v1/public/calendar-feeds/${token}`),
    '/api/v1/public/calendar-feeds/[redacted]',
  );
  assert.equal(
    urlForLog(`/api/v1/public/notification-unsubscribes/${token}?x=1`),
    '/api/v1/public/notification-unsubscribes/[redacted]?x=1',
  );
  assert.equal(
    urlForLog(`/api/v1/public/campaign-unsubscribes/${token}`),
    '/api/v1/public/campaign-unsubscribes/[redacted]',
  );
  assert.equal(
    urlForLog('/api/v1/auth/callback?code=secret&state=s&page=2'),
    '/api/v1/auth/callback?code=%5Bredacted%5D&state=%5Bredacted%5D&page=2',
  );
  assert.equal(
    urlForLog('/api/v1/classes/1?limit=5'),
    '/api/v1/classes/1?limit=5',
  );
  // What someone typed to find a person or record is not kept.
  assert.equal(
    urlForLog('/api/v1/me/record-search?query=Sam&organizationId=o'),
    '/api/v1/me/record-search?query=%5Bredacted%5D&organizationId=o',
  );
  assert.equal(urlForLog('/api/v1/go/abc'), '/api/v1/go/abc');
});

void test('names why email codes are off when they were meant to be on', () => {
  assert.equal(emailCodeConfigurationProblem({}), undefined);
  assert.match(
    emailCodeConfigurationProblem({
      AUTH_EMAIL_FROM: 'Becomuna <no-reply@example.test>',
      AUTH_EMAIL_CODE_SECRET: 'short',
    }) ?? '',
    /AUTH_EMAIL_CODE_SECRET/,
  );
  assert.match(
    emailCodeConfigurationProblem({ AUTH_EMAIL_CODE_SECRET: 'x'.repeat(40) }) ??
      '',
    /AUTH_EMAIL_FROM/,
  );
});
