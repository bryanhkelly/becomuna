import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createRequestTotals } from '../src/foundation/request-summary.js';

void test('totals name slow and failing routes, then start again', () => {
  const totals = createRequestTotals();
  assert.equal(totals.take(), undefined);
  for (let index = 0; index < 19; index += 1)
    totals.record('GET /fast', 200, 20);
  totals.record('GET /fast', 404, 900);
  totals.record('GET /slow', 200, 12_000.4);
  totals.record('POST /broken', 503, 60);
  totals.observeWaiting(3);
  totals.observeWaiting(1);
  assert.deepEqual(totals.take(), {
    requests: 22,
    refused: 1,
    failed: 1,
    mostWaiting: 3,
    routes: [
      {
        route: 'POST /broken',
        requests: 1,
        refused: 0,
        failed: 1,
        p95Ms: 60,
        slowestMs: 60,
      },
      {
        route: 'GET /slow',
        requests: 1,
        refused: 0,
        failed: 0,
        p95Ms: 12_000,
        slowestMs: 12_000,
      },
      {
        route: 'GET /fast',
        requests: 20,
        refused: 1,
        failed: 0,
        p95Ms: 50,
        slowestMs: 900,
      },
    ],
  });
  assert.equal(totals.take(), undefined);
});

void test('the API logs route patterns, never the address that was asked for', async () => {
  const app = await createApp(
    loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'fatal' }),
  );
  const logged: { details: unknown; message: string }[] = [];
  app.log.info = ((details: unknown, message: string) => {
    logged.push({ details, message });
  }) as unknown as typeof app.log.info;
  await app.inject({ url: '/api/v1/health/live?token=private-value' });
  await app.inject({ url: '/no/such/private-address' });
  await app.close();
  const summary = logged.find(({ message }) => message === 'Request summary.');
  assert.ok(summary);
  const text = JSON.stringify(summary.details);
  assert.match(text, /GET \/api\/v1\/health\/live"/);
  assert.match(text, /GET unmatched/);
  assert.doesNotMatch(text, /private/);
});
