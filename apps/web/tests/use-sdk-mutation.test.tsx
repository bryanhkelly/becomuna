import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import { useSdkMutation } from '../src/lib/use-sdk-mutation.js';

const dom = installTestDom();
const { act, cleanup, renderHook } = await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

void test('explicit command intent distinguishes changed payloads while retaining retry keys', async () => {
  const keys: string[] = [];
  const command = (key: string) => {
    keys.push(key);
    return Promise.reject(new Error('Uncertain outcome'));
  };
  const { result } = renderHook(() => useSdkMutation<string>());
  await act(async () => {
    await result.current.execute(command, { intent: 'track-A' });
  });
  await act(async () => {
    await result.current.execute(command, { intent: 'track-A' });
  });
  await act(async () => {
    await result.current.execute(command, { intent: 'track-B' });
  });
  assert.equal(keys[0], keys[1]);
  assert.notEqual(keys[1], keys[2]);
  assert.equal(result.current.pending, false);
});

void test('refresh runs after acceptance and a read failure retains the receipt', async () => {
  const { result } = renderHook(() => useSdkMutation<string>());
  let refreshed = 0;
  await act(async () => {
    await result.current.execute(() => Promise.resolve('receipt'), {
      refresh: [
        () => {
          refreshed += 1;
          return Promise.reject(new Error('Read unavailable'));
        },
      ],
    });
  });
  assert.equal(refreshed, 1);
  assert.equal(result.current.result, 'receipt');
  assert.equal(result.current.error, undefined);
  assert.ok(result.current.refreshError instanceof Error);
});

void test('all readbacks settle even if one callback fails', async () => {
  const { result } = renderHook(() => useSdkMutation<string>());
  let refreshed = false;
  await act(async () => {
    await result.current.execute(() => Promise.resolve('receipt'), {
      onAccepted: () => Promise.reject(new Error('Callback failed')),
      refresh: [
        () => {
          refreshed = true;
          return Promise.resolve();
        },
      ],
    });
  });
  assert.equal(refreshed, true);
  assert.equal(result.current.accepted, true);
  assert.equal(result.current.result, 'receipt');
  assert.ok(result.current.refreshError instanceof Error);
});
