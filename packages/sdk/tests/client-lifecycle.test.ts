import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acceptCommandAttempt,
  createCommandAttempt,
  createQueryRefreshQueue,
  queryStateForKey,
  resetCommandAttempt,
  setCommandIntent,
} from '../src/client-lifecycle.js';
import { namedScope } from '../src/session-scope.js';
import { iterateCollection } from '../src/index.js';

void test('pure client scope distinguishes represented grants', () => {
  const base = {
    actor: { personId: 'actor' },
    workspace: { operationId: 'operation', siteId: 'site' },
  };
  const first = namedScope(
    { ...base, context: { grantId: 'first' } },
    'organization',
  );
  const second = namedScope(
    { ...base, context: { grantId: 'second' } },
    'organization',
  );
  assert.notEqual(first, second);
  const previous = {
    key: first,
    data: 'private result',
    error: undefined,
    loading: false,
  };
  assert.equal(queryStateForKey(second, previous).data, undefined);
});

void test('refresh failures reject waiting callers without losing new refreshes', async () => {
  const queue = createQueryRefreshQueue();
  const first = queue.request();
  const second = queue.request();
  queue.settle(first.id, { error: new Error('readback failed') });
  await assert.rejects(first.done, /readback failed/);
  queue.settle(second.id);
  await second.done;
});

void test('command identity survives retries and rotates only on new intent or acceptance', () => {
  let sequence = 0;
  const newKey = () => String(++sequence);
  const attempt = createCommandAttempt(newKey);
  setCommandIntent(attempt, 'first payload', newKey);
  const first = attempt.key;
  setCommandIntent(attempt, 'first payload', newKey);
  assert.equal(attempt.key, first);
  setCommandIntent(attempt, undefined, newKey);
  assert.equal(attempt.key, first);
  setCommandIntent(attempt, 'changed payload', newKey);
  assert.notEqual(attempt.key, first);
  const changed = attempt.key;
  acceptCommandAttempt(attempt, newKey);
  assert.notEqual(attempt.key, changed);
  const accepted = attempt.key;
  resetCommandAttempt(attempt, newKey);
  assert.notEqual(attempt.key, accepted);
  assert.equal(attempt.intent, undefined);
});

void test('collection iteration stops on a repeated cursor and reports an incomplete collection', async () => {
  const requests: (string | null)[] = [];
  const result = await iterateCollection((cursor) => {
    requests.push(cursor);
    return Promise.resolve({
      items: [cursor ?? 'first'],
      nextCursor: 'second',
    });
  });
  assert.deepEqual(requests, [null, 'second']);
  assert.deepEqual(result, {
    items: ['first', 'second'],
    complete: false,
    nextCursor: 'second',
  });
});
