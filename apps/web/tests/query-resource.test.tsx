import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import {
  clearQueryCache,
  defineSdkResource,
  invalidateSdkQuery,
  invalidateSdkResource,
  useSdkQuery,
} from '../src/lib/query.js';
import { useSdkMutation } from '../src/lib/use-sdk-mutation.js';
import { ApiRequestError } from '../src/lib/api-error.js';
import { queryView } from '../src/lib/page-state.js';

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

void test('opted-in read-only view retains a successful read on known transient failure only', async () => {
  let error: Error | undefined;
  const read = () =>
    error ? Promise.reject(error) : Promise.resolve('authorized');
  const retained = renderHook(() =>
    useSdkQuery('scope:retained', read, { retainOnTransientError: true }),
  );
  const legacy = renderHook(() => useSdkQuery('scope:retained', read));
  await waitFor(() => assert.equal(retained.result.current.data, 'authorized'));
  const timestamp = retained.result.current.lastUpdatedAt;
  assert.ok(timestamp);
  error = new ApiRequestError({
    code: 'unavailable',
    correlationId: 'test',
    message: 'Unavailable',
  });
  await act(async () => {
    await assert.rejects(retained.result.current.refetch());
  });
  assert.equal(retained.result.current.data, 'authorized');
  assert.equal(retained.result.current.lastUpdatedAt, timestamp);
  assert.equal(queryView(retained.result.current, 'Loading').kind, 'ready');
  assert.equal(legacy.result.current.data, undefined);

  error = new ApiRequestError({
    code: 'forbidden',
    correlationId: 'test',
    message: 'Forbidden',
  });
  await act(async () => {
    await assert.rejects(retained.result.current.refetch());
  });
  assert.equal(retained.result.current.data, undefined);
  assert.equal(retained.result.current.lastUpdatedAt, undefined);
  assert.equal(
    queryView(retained.result.current, 'Loading').kind,
    'restricted',
  );
});

void test('unknown failures drop data and typed resource invalidation stays scoped', async () => {
  const resource = defineSdkResource<[string], number>('typed');
  let value = 1;
  let fail = false;
  const read = () =>
    fail
      ? Promise.reject(new Error('Unknown failure'))
      : Promise.resolve(value);
  const first = renderHook(() =>
    resource.use('scope-a', ['one'], read, { retainOnTransientError: true }),
  );
  const second = renderHook(() =>
    resource.use('scope-b', ['one'], read, { retainOnTransientError: true }),
  );
  await waitFor(() => assert.equal(first.result.current.data, 1));
  await waitFor(() => assert.equal(second.result.current.data, 1));
  value = 2;
  await act(async () => {
    await resource.invalidate('scope-a', ['one']);
  });
  assert.equal(first.result.current.data, 2);
  assert.equal(second.result.current.data, 1);
  fail = true;
  await act(async () => {
    await assert.rejects(resource.invalidate('scope-a', ['one']));
  });
  assert.equal(first.result.current.data, undefined);
  assert.equal(second.result.current.data, 1);
});

void test('resource-prefix invalidation coalesces same-turn refreshes and preserves other scoped records', async () => {
  const resource = defineSdkResource<[string, string], number>('finance');
  let count = 0;
  const read = () => Promise.resolve(++count);
  const first = renderHook(() =>
    resource.use('actor-a', ['org-one', 'sales'], read),
  );
  const related = renderHook(() =>
    resource.use('actor-a', ['org-one', 'payouts'], read),
  );
  const unrelated = renderHook(() =>
    resource.use('actor-a', ['org-two', 'sales'], read),
  );
  await waitFor(() => {
    assert.equal(first.result.current.data, 1);
    assert.equal(related.result.current.data, 2);
    assert.equal(unrelated.result.current.data, 3);
  });
  await act(async () => {
    await Promise.all([
      invalidateSdkResource('actor-a', 'finance', ['org-one']),
      first.result.current.refetch(),
    ]);
  });
  assert.equal(count, 5);
  assert.equal(first.result.current.data, 4);
  assert.equal(related.result.current.data, 5);
  assert.equal(unrelated.result.current.data, 3);
});

void test('a command receipt supersedes an older in-flight read', async () => {
  let finish!: (value: number) => void;
  let signal: AbortSignal | undefined;
  const view = renderHook(() =>
    useSdkQuery('scope:write-receipt', (nextSignal) => {
      signal = nextSignal;
      return new Promise<number>((resolve) => {
        finish = resolve;
      });
    }),
  );
  await waitFor(() => assert.ok(signal));
  await act(async () => {
    view.result.current.setData(2);
    await Promise.resolve();
  });
  assert.equal(signal?.aborted, true);
  await act(async () => {
    finish(1);
    await Promise.resolve();
  });
  assert.equal(view.result.current.data, 2);
  assert.ok(view.result.current.lastUpdatedAt);
});
