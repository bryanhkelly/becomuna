import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app.js';

const config = {
  NODE_ENV: 'test' as const,
  HOST: '127.0.0.1',
  PORT: 3000,
  LOG_LEVEL: 'fatal' as const,
};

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

void test('reports readiness without claiming unavailable dependencies', async () => {
  const app = await createApp(config);

  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/health/ready',
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { status: 'ready', dependencies: [] });
  assert.match(String(response.headers['x-request-id']), /^[0-9a-f-]{36}$/);
  await app.close();
});
