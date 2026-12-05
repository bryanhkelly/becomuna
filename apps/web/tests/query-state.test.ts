import assert from 'node:assert/strict';
import test from 'node:test';
import { createQueryRefreshQueue, queryStateForKey } from '../src/lib/query.js';

void test('changing resource keys immediately hides the previous record', () => {
  const previous = {
    key: 'scope-a:record:one',
    data: { id: 'one' },
    error: undefined,
    loading: false,
  };
  assert.deepEqual(queryStateForKey('scope-a:record:two', previous), {
    key: 'scope-a:record:two',
    data: undefined,
    error: undefined,
    loading: true,
  });
});

void test('changing represented context does not expose the old result', () => {
  const previous = {
    key: 'scope-a:record:one',
    data: { id: 'one' },
    error: new Error('Previous request failed'),
    loading: false,
  };
  assert.deepEqual(queryStateForKey('scope-b:record:one', previous), {
    key: 'scope-b:record:one',
    data: undefined,
    error: undefined,
    loading: true,
  });
});

void test('the current resource retains its own state', () => {
  const state = {
    key: 'scope-a:record:one',
    data: { id: 'one' },
    error: undefined,
    loading: false,
  };
  assert.equal(queryStateForKey(state.key, state), state);
});

void test('refresh waits for readback and a newer refresh settles superseded callers', async () => {
  const queue = createQueryRefreshQueue();
  const first = queue.request();
  const second = queue.request();
  let complete = false;
  void second.done.then(() => {
    complete = true;
  });
  await Promise.resolve();
  assert.equal(complete, false);
  queue.settle(second.id);
  await Promise.all([first.done, second.done]);
  assert.equal(complete, true);
});

void test('older completion cannot settle a newer refresh and scope cleanup cancels it', async () => {
  const queue = createQueryRefreshQueue();
  const first = queue.request();
  const second = queue.request();
  let complete = false;
  void second.done.then(() => {
    complete = true;
  });
  queue.settle(first.id);
  await first.done;
  assert.equal(complete, false);
  queue.cancel();
  await second.done;
  assert.equal(complete, true);
});
