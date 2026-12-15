import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createQueryRefreshQueue,
  queryStateForKey,
} from '../src/client-lifecycle.js';
import { namedScope } from '../src/session-scope.js';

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
