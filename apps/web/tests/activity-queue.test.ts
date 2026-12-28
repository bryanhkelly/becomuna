import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createActivityQueue,
  type ActivityBatch,
  type ActivityDelivery,
} from '../src/lib/activity-queue.js';

const scope = {
  sessionId: 'session-a',
  grantId: 'grant-a',
  clientInstanceId: 'client-a',
};
const observation = { kind: 'page_view', pageId: 'me.activity' } as const;

void test('retry preserves event IDs and sends only allowlisted fields', async () => {
  let time = 0;
  let id = 0;
  const batches: ActivityBatch[] = [];
  const queue = createActivityQueue({
    scope,
    permits: (event) => event.pageId === 'me.activity',
    newId: () => String(++id),
    now: () => time,
    send: (batch) => {
      batches.push(batch);
      if (batches.length === 1) return Promise.resolve({ status: 'retry' });
      return Promise.resolve({
        status: 'accepted',
        items: batch.events.map((event) => ({
          eventId: event.eventId,
          id: 'persisted-' + event.eventId,
        })),
      });
    },
  });
  const extra = { ...observation, password: 'synthetic-secret' };
  assert.equal(queue.enqueue(extra), true);
  assert.equal(queue.enqueue({ ...observation, pageId: 'sensitive' }), false);
  await queue.flush();
  await queue.flush();
  assert.equal(batches.length, 1);
  time = 1000;
  await queue.flush();
  assert.deepEqual(batches[0], batches[1]);
  assert.equal(JSON.stringify(batches).includes('synthetic-secret'), false);
  assert.equal(queue.size, 0);
});

void test('scope disposal aborts an in-flight batch and discards buffered events', async () => {
  let resolve!: (result: ActivityDelivery) => void;
  let signal: AbortSignal | undefined;
  const queue = createActivityQueue({
    scope,
    permits: () => true,
    newId: () => 'event-a',
    send: (_batch, nextSignal) => {
      signal = nextSignal;
      return new Promise((done) => {
        resolve = done;
      });
    },
  });
  queue.enqueue(observation);
  const delivery = queue.flush();
  queue.dispose();
  assert.equal(signal?.aborted, true);
  resolve({ status: 'retry' });
  await delivery;
  assert.equal(queue.size, 0);
  assert.equal(queue.enqueue(observation), false);
});

void test('capacity and permanent context rejection bound pending work', async () => {
  let id = 0;
  let sent = 0;
  const queue = createActivityQueue({
    scope,
    permits: () => true,
    newId: () => String(++id),
    send: (batch) => {
      sent = batch.events.length;
      return Promise.resolve({ status: 'discard' });
    },
  });
  for (let index = 0; index < 100; index++) {
    assert.equal(queue.enqueue(observation), true);
  }
  assert.equal(queue.enqueue(observation), false);
  await queue.flush();
  assert.equal(sent, 25);
  assert.equal(queue.size, 0);
  assert.equal(queue.enqueue(observation), false);
});

void test('rate limiting honors bounded retry delay and replays unchanged observations', async () => {
  let time = 0;
  const batches: ActivityBatch[] = [];
  const queue = createActivityQueue({
    scope,
    permits: () => true,
    newId: () => 'event-a',
    now: () => time,
    send: (batch) => {
      batches.push(batch);
      return Promise.resolve(
        batches.length === 1
          ? { status: 'retry', retryAfterMs: 60_000 }
          : {
              status: 'accepted',
              items: [{ eventId: 'event-a', id: 'persisted-a' }],
            },
      );
    },
  });
  queue.enqueue(observation);
  await queue.flush();
  time = 59_999;
  await queue.flush();
  assert.equal(batches.length, 1);
  time = 60_000;
  await queue.flush();
  assert.deepEqual(batches[0], batches[1]);
  assert.equal(queue.size, 0);
});

void test('aggregate diagnostics measure loss without retaining observation identities', async () => {
  let next = 0;
  const queue = createActivityQueue({
    scope,
    permits: () => true,
    newId: () => String(++next),
    send: () => Promise.resolve({ status: 'discard' }),
  });
  for (let i = 0; i < 101; i++) queue.enqueue(observation);
  await queue.flush();
  assert.deepEqual(queue.diagnostics, {
    accepted: 0,
    dropped: { capacity: 1, exhausted: 0, discarded: 100 },
  });
});
