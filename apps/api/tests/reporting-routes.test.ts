import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const config = loadConfig({
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: '3000',
  LOG_LEVEL: 'fatal',
});
const id = '10000000-0000-4000-8000-000000000013';
const prefix = '/api/v1/organizations/' + id + '/reporting';
const capture = {
  scopeId: id,
  metricVersionId: id,
  start: '2025-01-01',
  end: '2025-02-01',
  grantIds: [],
  currency: null,
  predecessorId: null,
  filters: {},
};
const cases = [
  {
    method: 'GET',
    suffix: '/executive-scorecard?start=2025-01-01&end=2025-02-01&currency=USD',
  },
  { method: 'GET', suffix: '/metrics' },
  { method: 'GET', suffix: '/metrics/' + id + '/grants' },
  { method: 'GET', suffix: '/observations/' + id },
  { method: 'POST', suffix: '/observations', payload: capture },
  {
    method: 'POST',
    suffix: '/coverage-proposals',
    payload: {
      observationId: id,
      scopeId: id,
      state: 'complete',
      coveredThrough: '2025-02-01T00:00:00Z',
      evidenceVersionId: id,
      evidenceDigest: 'synthetic',
      predecessorId: null,
    },
  },
  {
    method: 'POST',
    suffix: '/coverage-proposals/' + id + '/decision',
    payload: { decision: 'approved' },
  },
  { method: 'POST', suffix: '/reviews', payload: { observationId: id } },
  {
    method: 'POST',
    suffix: '/reviews/' + id + '/decision',
    payload: { decision: 'rejected' },
  },
  { method: 'POST', suffix: '/reviews/' + id + '/revoke' },
  { method: 'GET', suffix: '/reviews/' + id },
] as const;

void test('reporting governance routes require bearer authentication', async () => {
  const app = await createApp(config);
  try {
    for (const entry of cases) {
      const result = await app.inject({
        method: entry.method,
        url: prefix + entry.suffix,
        ...('payload' in entry ? { payload: entry.payload } : {}),
      });
      assert.equal(result.statusCode, 401, entry.suffix);
      const response: unknown = result.json();
      assert.ok(response && typeof response === 'object' && 'code' in response);
      assert.equal(response.code, 'unauthenticated');
    }
  } finally {
    await app.close();
  }
});

void test('reporting capture rejects unbounded or unknown request fields', async () => {
  const app = await createApp(config);
  try {
    const headers = { authorization: 'Bearer ' + 'x'.repeat(32) };
    for (const payload of [
      { ...capture, ownerId: id },
      { ...capture, filters: { rawSql: 'select 1' } },
      { ...capture, grantIds: [id, id] },
      { ...capture, currency: 'usd' },
      { ...capture, start: 'not-a-date' },
    ]) {
      const result = await app.inject({
        method: 'POST',
        url: prefix + '/observations',
        headers,
        payload,
      });
      assert.equal(result.statusCode, 400, JSON.stringify(payload));
    }
  } finally {
    await app.close();
  }
});

void test('reporting routes are registered in canonical OpenAPI', async () => {
  const app = await createApp(config);
  try {
    await app.ready();
    const document = app.swagger() as {
      paths?: Record<
        string,
        { get?: { security?: unknown }; post?: { security?: unknown } }
      >;
    };
    const paths = document.paths ?? {};
    const operations = Object.entries(paths)
      .filter(([path]) => path.includes('/reporting/'))
      .flatMap(([, item]) => [item?.get, item?.post].filter(Boolean));
    assert.equal(operations.length, 11);
    for (const operation of operations) {
      assert.deepEqual(operation?.security, [{ bearerAuth: [] }]);
    }
  } finally {
    await app.close();
  }
});
