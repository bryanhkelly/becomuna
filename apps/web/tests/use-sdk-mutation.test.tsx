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

void test('changing draft scopes hides feedback and preserves unresolved command keys', async () => {
  const keys: string[] = [];
  const command = (key: string) => {
    keys.push(key);
    return Promise.reject(new Error('Outcome uncertain'));
  };
  const { result, rerender } = renderHook(
    ({ scope }) => useSdkMutation<string>(scope),
    { initialProps: { scope: 'record-a' } },
  );
  await act(async () => {
    await result.current.execute(command, { intent: 'same draft' });
  });
  assert.ok(result.current.error);
  rerender({ scope: 'record-b' });
  assert.equal(result.current.error, undefined);
  await act(async () => {
    await result.current.execute(command, { intent: 'same draft' });
  });
  rerender({ scope: 'record-a' });
  assert.equal(result.current.error, undefined);
  await act(async () => {
    await result.current.execute(command, { intent: 'same draft' });
  });
  assert.notEqual(keys[0], keys[1]);
  assert.equal(keys[0], keys[2]);
});

void test('leaving before acceptance still refreshes the lists it changed', async () => {
  for (const leave of ['scope', 'unmount'] as const) {
    const { result, rerender, unmount } = renderHook(
      ({ scope }) => useSdkMutation<string>(scope),
      { initialProps: { scope: 'first' } },
    );
    let accept: (value: string) => void = () => undefined;
    let refreshed = 0;
    let announced = 0;
    let running: Promise<unknown> = Promise.resolve();
    act(() => {
      running = result.current.execute(
        () =>
          new Promise<string>((resolve) => {
            accept = resolve;
          }),
        {
          onAccepted: () => {
            announced += 1;
          },
          refresh: [
            () => {
              refreshed += 1;
              return Promise.resolve();
            },
          ],
        },
      );
    });
    if (leave === 'scope') rerender({ scope: 'second' });
    else unmount();
    await act(async () => {
      accept('receipt');
      await running;
    });
    assert.equal(refreshed, 1, leave);
    assert.equal(announced, 0, leave);
    if (leave === 'scope') assert.equal(result.current.accepted, false);
  }
});

void test('late acceptance from another draft cannot publish or call its callback', async () => {
  const { result, rerender } = renderHook(
    ({ scope }) => useSdkMutation<string>(scope),
    { initialProps: { scope: 'record-a' } },
  );
  let finish!: (value: string) => void;
  let accepted = false;
  const pending = new Promise<string>((resolve) => {
    finish = resolve;
  });
  let execution: Promise<string | undefined> | undefined;
  act(() => {
    execution = result.current.execute(() => pending, {
      onAccepted: () => {
        accepted = true;
      },
    });
  });
  assert.equal(result.current.pending, true);
  rerender({ scope: 'record-b' });
  assert.equal(result.current.pending, false);
  await act(async () => {
    await result.current.execute(() => Promise.resolve('record-b-receipt'));
  });
  await act(async () => {
    finish('record-a-receipt');
    await execution;
  });
  assert.equal(accepted, false);
  assert.equal(result.current.result, 'record-b-receipt');
});

void test('returning to an in-flight draft requires reconciliation without detached callbacks', async () => {
  const { result, rerender } = renderHook(
    ({ scope }) => useSdkMutation<string>(scope),
    { initialProps: { scope: 'record-a' } },
  );
  let finish!: (value: string) => void;
  const keys: string[] = [];
  let accepted = false;
  const pending = new Promise<string>((resolve) => {
    finish = resolve;
  });
  let execution: Promise<string | undefined> | undefined;
  act(() => {
    execution = result.current.execute(
      (key) => {
        keys.push(key);
        return pending;
      },
      {
        intent: 'same',
        onAccepted: () => {
          accepted = true;
        },
      },
    );
  });
  rerender({ scope: 'record-b' });
  rerender({ scope: 'record-a' });
  assert.equal(result.current.pending, true);
  await act(async () => {
    finish('accepted');
    await execution;
  });
  assert.equal(result.current.pending, false);
  assert.equal(accepted, false);
  await act(async () => {
    await result.current.execute(
      (key) => {
        keys.push(key);
        return Promise.resolve('reconciled');
      },
      { intent: 'same' },
    );
  });
  assert.equal(keys[0], keys[1]);
  assert.equal(result.current.result, 'reconciled');
});
