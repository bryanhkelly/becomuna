import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { readHostMedia } from '../src/modules/launch/host-media-delivery.js';
import { projectHostSchedule } from '../src/modules/launch/host-schedule-projection.js';
import type { PublicEventRow } from '../src/modules/launch/repository.js';

const assetId = '00000000-0000-4000-8000-000000000001';
const otherId = '00000000-0000-4000-8000-000000000002';
const actualBytes = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415408d763f8cfc0f01f00050001ff89993d1d0000000049454e44ae426082',
  'hex',
);
const digest = createHash('sha256').update(actualBytes).digest('hex');
const source = {
  source: 'website' as const,
  purpose: 'hero',
  assetId,
  organizationId: otherId,
  contentType: 'image/png',
  size: actualBytes.length,
  sha256: digest,
};
const sign = () => 'https://storage.example/authorized';
const reply = (bytes: Buffer) =>
  Promise.resolve(
    new Response(new Uint8Array(bytes), {
      headers: {
        'content-length': String(bytes.length),
        'content-type': 'image/png',
      },
    }),
  );

void test('host media only reads verified authorized immutable raster bytes', async () => {
  const delivered = await readHostMedia([source], assetId, digest, sign, () =>
    reply(actualBytes),
  );
  assert.deepEqual(delivered.bytes, actualBytes);
  assert.equal(delivered.headers['Cache-Control'], 'no-store');
  assert.equal(delivered.headers['X-Content-Type-Options'], 'nosniff');
  await assert.rejects(
    readHostMedia([], assetId, digest, sign, () => {
      throw Error('unexpected request');
    }),
    /unavailable/,
  );
  await assert.rejects(
    readHostMedia([source], otherId, digest, sign, () => {
      throw Error('unexpected request');
    }),
    /unavailable/,
  );
  const altered = Buffer.from(actualBytes);
  altered[10] = (altered[10] ?? 0) ^ 1;
  await assert.rejects(
    readHostMedia([source], assetId, digest, sign, () => reply(altered)),
    /unavailable/,
  );
  await assert.rejects(
    readHostMedia(
      [source],
      assetId,
      digest,
      () => 'http://storage.example/private',
      () => reply(actualBytes),
    ),
    /unavailable/,
  );
});

void test('schedule projects actual scheduled event instants and preserves authored collisions', () => {
  const event: PublicEventRow = {
    event_id: assetId,
    title: 'Public event',
    description: null,
    purpose: 'community',
    event_state: 'scheduled',
    starts_at: new Date('2031-04-07T17:00:00Z'),
    ends_at: new Date('2031-04-07T18:00:00Z'),
    timezone: 'America/Los_Angeles',
    site_name: null,
  };
  const pages = [
    { id: 'calendar', intent: 'schedule' },
    { id: 'home', intent: 'home' },
  ];
  const rows = projectHostSchedule(
    pages,
    [],
    [event, { ...event, event_id: otherId, event_state: 'cancelled' }],
  );
  assert.equal(rows.items.length, 1);
  assert.equal(rows.schedules[0]?.sessions[0]?.start, '2031-04-07T17:00:00Z');
  assert.equal(rows.schedules[0]?.sessions[0]?.item, 'event-' + assetId);
  const authored = {
    id: 'event-' + assetId,
    kind: 'article',
    title: 'Authored content',
  };
  const collision = projectHostSchedule(pages, [authored], [event]);
  assert.deepEqual(collision.items, [authored]);
  assert.equal(collision.schedules[0]?.sessions.length, 0);
});
