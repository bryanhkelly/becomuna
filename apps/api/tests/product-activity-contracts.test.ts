import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  parseActivityBatch,
  personalActivityDefinitions,
} from '../src/modules/product-activity/contracts.js';
import { createProductActivityService } from '../src/modules/product-activity/service.js';
import type { Database } from '../src/foundation/database.js';

const id = (n: number) =>
  '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
const event = {
  eventId: id(4),
  kind: 'action',
  pageId: 'me.activity',
  actionId: 'me.activity.next',
};
const batch = {
  sessionId: id(1),
  grantId: id(2),
  clientInstanceId: id(3),
  events: [event],
};

void test('activity registry accepts classified personal observations only', () => {
  assert.deepEqual(parseActivityBatch(batch), batch);
  assert.equal(
    parseActivityBatch({
      ...batch,
      events: [{ eventId: id(5), kind: 'page_view', pageId: 'me.calendar' }],
    }).events.length,
    1,
  );
  for (const events of [
    [],
    Array.from({ length: 26 }, (_, i) => ({ ...event, eventId: id(i + 10) })),
    [event, event],
    [{ ...event, pageId: 'me.settings' }],
    [{ ...event, actionId: 'unregistered.action' }],
    [{ ...event, pageId: '/student-services/safeguarding/123' }],
    [{ ...event, kind: 'page_view' }],
    [{ ...event, actionId: undefined }],
    [{ ...event, payload: { password: 'synthetic-secret' } }],
    [{ ...event, url: 'https://example.org/?token=synthetic' }],
    [{ ...event, eventId: 'not-uuid' }],
  ]) {
    assert.throws(() => parseActivityBatch({ ...batch, events }), /invalid/);
  }
  assert.throws(
    () => parseActivityBatch({ ...batch, actorPersonId: id(9) }),
    /invalid/,
  );
});

void test('invalid batches cannot reach the database', () => {
  let calls = 0;
  const database: Database = {
    run() {
      calls++;
      throw new Error('unexpected database access');
    },
    readiness: () => Promise.resolve({ ok: true }),
    close: () => Promise.resolve(),
  };
  const service = createProductActivityService(database);
  assert.throws(
    () => service.ingest('synthetic', { ...batch, events: [] }),
    /invalid/,
  );
  assert.throws(() => service.listCurrent('synthetic', 100), /invalid/);
  assert.equal(calls, 0);
});

function registryRows(): string[] {
  const directory = fileURLToPath(
    new URL('../../../packages/database/schema/forward/', import.meta.url),
  );
  return readdirSync(directory)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .flatMap((name) => {
      const source = readFileSync(join(directory, name), 'utf8');
      return source
        .split('INSERT INTO public.product_activity_identifiers')
        .slice(1)
        .flatMap((seed) =>
          [
            ...seed
              .slice(0, seed.indexOf(';'))
              .matchAll(/\('(page|action)', '([^']+)', '([^']+)'\)/g),
          ].map((match) => `${match[1]} ${match[2]} ${match[3]}`),
        );
    });
}

void test('the activity allowlist equals the database identifier registry', () => {
  const rows = registryRows();
  const expected = Object.entries(personalActivityDefinitions).flatMap(
    ([pageId, actionIds]) => [
      `page ${pageId} ${pageId}`,
      ...actionIds.map((actionId) => `action ${pageId} ${actionId}`),
    ],
  );
  assert.deepEqual(rows.sort(), expected.sort());
});
