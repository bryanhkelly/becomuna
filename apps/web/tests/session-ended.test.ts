import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSessionEndMonitor,
  sessionEndMessage,
  sessionEndReason,
  sessionRefused,
} from '../src/lib/session-ended.js';

const credential = 'current-credential-0123456789';
const request = (token?: string) =>
  new Request('https://api.example.test/api/v1/classes', {
    headers: token ? { Authorization: 'Bearer ' + token } : {},
  });
const response = (status: number) => new Response(null, { status });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function harness(statuses: (number | Error)[]) {
  const confirmations: string[] = [];
  const ended: string[] = [];
  const monitor = createSessionEndMonitor({
    confirm(token) {
      confirmations.push(token);
      const next = statuses.shift() ?? 200;
      return next instanceof Error
        ? Promise.reject(next)
        : Promise.resolve(next);
    },
    onEnded: (token) => ended.push(token),
  });
  monitor.setCredential(credential);
  return { monitor, confirmations, ended };
}

void test('a confirmed 401 for the current credential ends the session once', async () => {
  const { monitor, confirmations, ended } = harness([401]);
  monitor.observe(request(credential), response(401));
  monitor.observe(request(credential), response(401));
  await settle();
  assert.deepEqual(confirmations, [credential]);
  assert.deepEqual(ended, [credential]);
});

void test('a 401 the current-session read does not confirm keeps the session', async () => {
  const { monitor, ended } = harness([200]);
  monitor.observe(request(credential), response(401));
  await settle();
  assert.deepEqual(ended, []);
});

void test('network failure while confirming is not treated as an ended session', async () => {
  const { monitor, confirmations, ended } = harness([
    new TypeError('offline'),
    401,
  ]);
  monitor.observe(request(credential), response(401));
  await settle();
  assert.deepEqual(ended, []);
  // The failed confirmation does not block a later one.
  monitor.observe(request(credential), response(401));
  await settle();
  assert.equal(confirmations.length, 2);
  assert.deepEqual(ended, [credential]);
});

void test('only 401s to requests carrying the current credential are checked', async () => {
  const { monitor, confirmations } = harness([]);
  monitor.observe(request(credential), response(403));
  monitor.observe(request(credential), response(500));
  monitor.observe(request(), response(401));
  monitor.observe(request('previous-credential-0123456789'), response(401));
  monitor.setCredential('');
  monitor.observe(request(credential), response(401));
  await settle();
  assert.deepEqual(confirmations, []);
});

void test('signing in again during confirmation does not end the new session', async () => {
  let release: (status: number) => void = () => undefined;
  const ended: string[] = [];
  const monitor = createSessionEndMonitor({
    confirm: () => new Promise<number>((resolve) => (release = resolve)),
    onEnded: (token) => ended.push(token),
  });
  monitor.setCredential(credential);
  monitor.observe(request(credential), response(401));
  monitor.setCredential('replacement-credential-0123456789');
  release(401);
  await settle();
  assert.deepEqual(ended, []);
});

void test('SDK requests observed through onResponse report a server-ended session', async () => {
  const { createServer } = await import('node:http');
  const { createBecomunaClient } = await import('@becomuna/sdk');
  const { installSessionEndMonitor, observeSessionResponse } =
    await import('../src/lib/session-ended.js');
  const seen: string[] = [];
  const server = createServer((incoming, outgoing) => {
    seen.push(
      `${incoming.method} ${incoming.url} ${incoming.headers.authorization ?? ''}`,
    );
    outgoing.writeHead(401, { 'content-type': 'application/json' });
    outgoing.end(
      JSON.stringify({
        code: 'unauthenticated',
        message: 'Authentication is required.',
        correlationId: 'test',
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const ended: string[] = [];
  const monitor = createSessionEndMonitor({
    async confirm(token) {
      const probe = createBecomunaClient({ baseUrl, accessToken: () => token });
      return (await probe.GET('/api/v1/auth/sessions/current')).response.status;
    },
    onEnded: (token) => ended.push(token),
  });
  monitor.setCredential(credential);
  const uninstall = installSessionEndMonitor(monitor);
  try {
    const client = createBecomunaClient({
      baseUrl,
      accessToken: () => credential,
      onResponse: observeSessionResponse,
    });
    const result = await client.GET('/api/v1/auth/contexts');
    assert.equal(result.response.status, 401);
    for (let attempt = 0; attempt < 50 && ended.length === 0; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.deepEqual(ended, [credential]);
    assert.deepEqual(seen, [
      `GET /api/v1/auth/contexts Bearer ${credential}`,
      `GET /api/v1/auth/sessions/current Bearer ${credential}`,
    ]);
  } finally {
    uninstall();
    await new Promise((resolve) => server.close(resolve));
  }
});

void test('the confirmed end reason reaches the session provider', async () => {
  const reasons: string[] = [];
  const monitor = createSessionEndMonitor({
    confirm: () =>
      Promise.resolve({
        status: 401,
        reason: sessionEndReason(
          new Response(null, {
            status: 401,
            headers: { 'x-becomuna-session-state': 'revoked' },
          }),
        ),
      }),
    onEnded: (_token, reason) => reasons.push(reason),
  });
  monitor.setCredential('token-reason');
  monitor.observe(
    new Request('http://api.test/x', {
      headers: { Authorization: 'Bearer token-reason' },
    }),
    new Response(null, { status: 401 }),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(reasons, ['revoked']);
  assert.match(sessionEndMessage('revoked'), /another device/);
  assert.equal(
    sessionEndReason(
      new Response(null, { headers: { 'x-becomuna-session-state': 'x' } }),
    ),
    'ended',
  );
});

void test('only a refusal from the server discards a saved session', () => {
  for (const status of [400, 401, 403, 404])
    assert.equal(sessionRefused(status), true, String(status));
  // No answer, a restart, a timeout or a rate limit keep the sign-in.
  for (const status of [undefined, 200, 408, 429, 500, 502, 503])
    assert.equal(sessionRefused(status), false, String(status));
});
