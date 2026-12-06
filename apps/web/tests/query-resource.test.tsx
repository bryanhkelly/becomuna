import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import {
  clearQueryCache,
  defineSdkResource,
  invalidateSdkQuery,
  useSdkQuery,
} from '../src/lib/query.js';
import { useSdkMutation } from '../src/lib/use-sdk-mutation.js';

const dom = installTestDom();
const { act, cleanup, renderHook, waitFor } =
  await import('@testing-library/react');
afterEach(() => {
  cleanup();
  clearQueryCache();
});
after(() => dom.window.close());

void test('same scoped query shares reads and invalidation updates both consumers', async () => {
  let calls = 0;
  const load = () => Promise.resolve(++calls);
  const first = renderHook(() => useSdkQuery('scope:record', load));
  const second = renderHook(() => useSdkQuery('scope:record', load));
  await waitFor(() => assert.equal(first.result.current.data, 1));
  assert.equal(second.result.current.data, 1);
  assert.equal(calls, 1);
  await act(async () => {
    await invalidateSdkQuery('scope:record');
  });
  assert.equal(first.result.current.data, 2);
  assert.equal(second.result.current.data, 2);
});

void test('real query failure preserves the accepted mutation receipt', async () => {
  let fail = false;
  const view = renderHook(() => ({
    read: useSdkQuery('scope:receipt', () =>
      fail ? Promise.reject(new Error('Read unavailable')) : Promise.resolve(1),
    ),
    write: useSdkMutation<string>(),
  }));
  await waitFor(() => assert.equal(view.result.current.read.data, 1));
  fail = true;
  await act(async () => {
    await view.result.current.write.execute(() => Promise.resolve('accepted'), {
      refresh: [view.result.current.read.refetch],
    });
  });
  assert.equal(view.result.current.write.result, 'accepted');
  assert.equal(view.result.current.write.error, undefined);
  assert.ok(view.result.current.write.refreshError instanceof Error);
  assert.ok(view.result.current.read.error instanceof Error);
});

void test('different scopes cannot share a resource', async () => {
  const first = renderHook(() =>
    useSdkQuery('actor-a:record', () => Promise.resolve('a')),
  );
  const second = renderHook(() =>
    useSdkQuery('actor-b:record', () => Promise.resolve('b')),
  );
  await waitFor(() => assert.equal(first.result.current.data, 'a'));
  await waitFor(() => assert.equal(second.result.current.data, 'b'));
});

void test('typed resource keys preserve argument boundaries and reuse matching reads', async () => {
  const resource = defineSdkResource<[string, string], number>('example');
  assert.notEqual(
    resource.key('scope', ['a:b', 'c']),
    resource.key('scope', ['a', 'b:c']),
  );
  let calls = 0;
  const load = () => Promise.resolve(++calls);
  const first = renderHook(() => resource.use('scope', ['a', 'b'], load));
  const second = renderHook(() => resource.use('scope', ['a', 'b'], load));
  await waitFor(() => assert.equal(first.result.current.data, 1));
  assert.equal(second.result.current.data, 1);
  assert.equal(calls, 1);
});
