import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createActivityRuntime,
  type ActivityRuntimeScope,
} from '../src/lib/activity-runtime.js';
import type { ActivityBatch } from '../src/lib/activity-queue.js';

void test('runtime is opt-in, classifies routes and deduplicates repeated renders', async () => {
  const batches: ActivityBatch[] = [];
  let next = 0;
  const runtime = createActivityRuntime({ newId: () => String(++next) });
  const scope: ActivityRuntimeScope = {
    generation: {},
    sessionId: 'session-a',
    grantId: 'grant-a',
    personalOnly: true,
    collectionAllowed: false,
    send: (batch) => {
      batches.push(batch);
      return Promise.resolve({
        status: 'accepted',
        items: batch.events.map((event) => ({
          eventId: event.eventId,
          id: 'persisted-' + event.eventId,
        })),
      });
    },
  };
  runtime.sync(scope, '/me/settings/activity', 'a');
  await runtime.flush();
  assert.equal(batches.length, 0);
  const allowed = { ...scope, collectionAllowed: true };
  runtime.sync(allowed, '/me/settings/activity', 'a');
  runtime.sync(allowed, '/me/settings/activity', 'a');
  runtime.sync(allowed, '/student-services/safeguarding/private-id', 'b');
  runtime.sync(allowed, '/calendar/new', 'c');
  await runtime.flush();
  assert.deepEqual(
    batches[0]?.events.map((event) => event.pageId),
    ['me.activity', 'me.calendar.events.new'],
  );
  assert.equal(JSON.stringify(batches).includes('private-id'), false);
  runtime.dispose();
});

void test('runtime drops old observations on credential and policy changes', async () => {
  const batches: ActivityBatch[] = [];
  let next = 0;
  const runtime = createActivityRuntime({ newId: () => String(++next) });
  const scope: ActivityRuntimeScope = {
    generation: {},
    sessionId: 'session-a',
    grantId: 'grant-a',
    personalOnly: true,
    collectionAllowed: true,
    send: (batch) => {
      batches.push(batch);
      return Promise.resolve({ status: 'discard' });
    },
  };
  runtime.sync(scope, '/me/settings/activity', 'a');
  runtime.sync({ ...scope, generation: {} }, '/me/settings', 'b');
  await runtime.flush();
  assert.deepEqual(
    batches[0]?.events.map((event) => event.pageId),
    ['me.settings'],
  );
  runtime.sync({ ...scope, generation: {} }, '/calendar/new', 'c');
  runtime.sync({ ...scope, collectionAllowed: false }, '/calendar/new', 'c');
  await runtime.flush();
  assert.equal(batches.length, 1);
  runtime.dispose();
});

void test('runtime drains several accepted batches without waiting for another interval', async () => {
  const batches: ActivityBatch[] = [];
  let next = 0;
  const runtime = createActivityRuntime({ newId: () => String(++next) });
  const scope: ActivityRuntimeScope = {
    generation: {},
    sessionId: 'session-a',
    grantId: 'grant-a',
    personalOnly: true,
    collectionAllowed: true,
    send: (batch) => {
      batches.push(batch);
      return Promise.resolve({
        status: 'accepted',
        items: batch.events.map((event) => ({
          eventId: event.eventId,
          id: 'persisted-' + event.eventId,
        })),
      });
    },
  };
  for (let index = 0; index < 60; index += 1)
    runtime.sync(scope, '/me/settings/activity', String(index));
  await runtime.flush();
  assert.deepEqual(
    batches.map((batch) => batch.events.length),
    [25, 25, 10],
  );
  assert.equal(
    new Set(
      batches.flatMap((batch) => batch.events.map((event) => event.eventId)),
    ).size,
    60,
  );
  runtime.dispose();
});
