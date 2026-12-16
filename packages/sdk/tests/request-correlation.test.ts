import assert from 'node:assert/strict';
import test from 'node:test';
import { createBecomunaClient } from '../src/index.js';

void test('SDK correlates public and authenticated requests without changing explicit IDs', async () => {
  const requests: Request[] = [];
  const fetcher: typeof fetch = (input, init) => {
    requests.push(new Request(input, init));
    return Promise.resolve(Response.json({ status: 'ok' }));
  };
  const anonymous = createBecomunaClient({
    baseUrl: 'https://api.example.org',
    fetch: fetcher,
  });
  const authenticated = createBecomunaClient({
    baseUrl: 'https://api.example.org',
    fetch: fetcher,
    accessToken: () => 'test-token',
  });
  await anonymous.GET('/api/v1/health/live');
  await authenticated.GET('/api/v1/health/live');
  await authenticated.GET('/api/v1/health/live', {
    headers: { 'x-request-id': 'explicit-id' },
  });
  const first = requests[0]?.headers.get('x-request-id');
  const second = requests[1]?.headers.get('x-request-id');
  assert.match(first ?? '', /^[0-9a-f-]{36}$/);
  assert.match(second ?? '', /^[0-9a-f-]{36}$/);
  assert.notEqual(first, second);
  assert.equal(requests[0]?.headers.get('authorization'), null);
  assert.equal(requests[1]?.headers.get('authorization'), 'Bearer test-token');
  assert.equal(requests[2]?.headers.get('x-request-id'), 'explicit-id');
});
