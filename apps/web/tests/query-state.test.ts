import assert from 'node:assert/strict';
import test from 'node:test';
import { queryStateForKey } from '../src/lib/query.js';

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
