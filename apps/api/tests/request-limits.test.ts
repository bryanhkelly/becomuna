import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import {
  createRequestLimiter,
  isLimited,
} from '../src/foundation/request-limits.js';

const school = '203.0.113.7';
const signedIn = (name: string, address = school) => ({
  address,
  authorization: `Bearer ${name}`,
});
const visitor = (address = school) => ({ address, authorization: undefined });

void test('each session has its own requests, whatever address it shares', () => {
  let time = 0;
  const limiter = createRequestLimiter({ session: 3, address: 2 }, () => time);
  for (const name of ['ada', 'grace', 'mary']) {
    assert.equal(limiter.admit(signedIn(name)), undefined);
    limiter.answered(signedIn(name), 200);
  }
  assert.equal(limiter.admit(signedIn('ada')), undefined);
  assert.equal(limiter.admit(signedIn('ada')), undefined);
  time = 20_000;
  assert.equal(limiter.admit(signedIn('ada')), 40);
  assert.equal(limiter.admit(signedIn('grace')), undefined);
  time = 60_000;
  assert.equal(limiter.admit(signedIn('ada')), undefined);
});

void test('guessed credentials stop their address and not the sessions working there', () => {
  const limiter = createRequestLimiter({ session: 9, address: 2 }, () => 0);
  limiter.answered(signedIn('ada'), 200);
  for (const [guess, status] of [
    ['one', 401],
    ['two', 400],
  ] as const) {
    assert.equal(limiter.admit(signedIn(guess)), undefined);
    limiter.answered(signedIn(guess), status);
  }
  assert.equal(limiter.admit(signedIn('three')), 60);
  assert.equal(limiter.admit(visitor()), 60);
  assert.equal(limiter.admit(visitor('198.51.100.4')), undefined);
  assert.equal(limiter.admit(signedIn('ada')), undefined);
  // A refused record is not a failed credential; an ended session is.
  limiter.answered(signedIn('ada'), 404);
  assert.equal(limiter.admit(signedIn('ada')), undefined);
  limiter.answered(signedIn('ada'), 401);
  assert.equal(limiter.admit(signedIn('ada')), 60);
});

void test('health checks, provider messages and browser preflights are not limited', () => {
  assert.equal(isLimited('GET', '/api/v1/health/ready'), false);
  assert.equal(isLimited('POST', '/api/v1/providers/stripe/webhook'), false);
  assert.equal(isLimited('POST', '/api/v1/provider-callbacks/livekit'), false);
  assert.equal(isLimited('OPTIONS', '/api/v1/session'), false);
  assert.equal(isLimited('POST', '/api/v1/auth/sessions'), true);
  assert.equal(isLimited('GET', '/api/v1/healthy?/api/v1/health/'), true);
});

void test('the API answers a caller over the limit with when to return', async () => {
  const app = await createApp(
    loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'fatal' }),
    { requestLimits: { session: 2, address: 2 } },
  );
  const send = (headers: Record<string, string> = {}) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/sessions',
      headers: { 'content-type': 'application/json', ...headers },
      payload: '{}',
    });
  try {
    await app.ready();
    // An open route proves nothing about a credential sent with it.
    assert.equal((await send({ authorization: 'Bearer a' })).statusCode, 400);
    assert.equal((await send({ authorization: 'Bearer b' })).statusCode, 400);
    const refused = await send({ 'x-request-id': 'limited-1' });
    assert.equal(refused.statusCode, 429);
    assert.match(String(refused.headers['retry-after']), /^[1-9]\d?$/);
    assert.deepEqual(refused.json(), {
      code: 'rate_limited',
      message: 'Too many requests. Wait a minute and try again.',
      correlationId: 'limited-1',
    });
    const live = await app.inject({ url: '/api/v1/health/live' });
    assert.equal(live.statusCode, 200);
  } finally {
    await app.close();
  }
});
