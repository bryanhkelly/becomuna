import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acknowledgeConversation,
  conversationReadPlan,
  createConversationReceiptDrain,
} from '../src/lib/conversation-read-receipt.js';

void test('acknowledges only delivered unread messages, not hidden or own messages', async () => {
  const plan = conversationReadPlan(
    [
      { messageId: 'b', unread: true, isOwn: false, hidden: false },
      { messageId: 'a', unread: true, isOwn: false, hidden: false },
      { messageId: 'a', unread: true, isOwn: false, hidden: false },
      { messageId: 'own', unread: true, isOwn: true, hidden: false },
      { messageId: 'hidden', unread: true, isOwn: false, hidden: true },
      { messageId: 'read', unread: false, isOwn: false, hidden: false },
    ],
    true,
  );
  assert.deepEqual(plan, { ids: ['a', 'b'], clearMark: true });
  const commands: string[] = [];
  await acknowledgeConversation(
    plan,
    (id) => {
      commands.push(id);
      return Promise.resolve();
    },
    () => {
      commands.push('clear');
      return Promise.resolve();
    },
  );
  assert.deepEqual(commands, ['a', 'b', 'clear']);
});

void test('waits for the full bounded batch on failure; a manual mark cannot race it', async () => {
  const commands: string[] = [];
  await assert.rejects(
    acknowledgeConversation(
      { ids: ['a', 'b', 'c', 'd', 'e'], clearMark: true },
      async (id) => {
        if (id === 'a') throw new Error('unavailable');
        await new Promise((resolve) => setTimeout(resolve, 1));
        commands.push(id);
      },
      () => {
        commands.push('clear');
        return Promise.resolve();
      },
    ),
  );
  assert.deepEqual(commands.sort(), ['b', 'c', 'd']);
});

void test('a replacement window waits for the current receipt batch and skips accepted IDs', async () => {
  const drain = createConversationReceiptDrain();
  const original = { ids: ['a', 'b'], clearMark: false };
  const updated = { ids: ['a', 'b', 'c'], clearMark: false };
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  let finish!: () => void;
  const complete = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const commands: string[] = [];
  function first() {
    drain.start(first, async () => {
      commands.push('first');
      await waiting;
      drain.accept(original);
    });
  }
  function second() {
    drain.start(second, () => {
      commands.push(...drain.outstanding(updated).ids);
      finish();
      return Promise.resolve();
    });
  }
  const detach = drain.attach(first);
  first();
  detach();
  drain.attach(second);
  second();
  await Promise.resolve();
  assert.deepEqual(commands, ['first']);
  release();
  await complete;
  assert.deepEqual(commands, ['first', 'c']);
});

void test('manual unread pauses every window until the accepted receipt settles', async () => {
  const drain = createConversationReceiptDrain();
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  const calls: string[] = [];
  function first() {
    drain.start(first, async () => {
      calls.push('first');
      await waiting;
    });
  }
  function second() {
    drain.start(second, () => {
      calls.push('second');
      return Promise.resolve();
    });
  }
  drain.attach(first);
  first();
  drain.attach(second);
  const paused = drain.pause();
  second();
  await Promise.resolve();
  assert.deepEqual(calls, ['first']);
  release();
  await paused;
  assert.equal(drain.paused, true);
  assert.deepEqual(calls, ['first']);
  drain.resume();
  await Promise.resolve();
  assert.deepEqual(calls, ['first', 'second']);
});

void test('a failed batch does not immediately restart the same window or suppress unaccepted IDs', async () => {
  const drain = createConversationReceiptDrain();
  let calls = 0;
  function run() {
    drain.start(run, () => {
      calls++;
      return Promise.reject(new Error('transient'));
    });
  }
  drain.attach(run);
  run();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls, 1);
  assert.deepEqual(drain.outstanding({ ids: ['a'], clearMark: true }), {
    ids: ['a'],
    clearMark: true,
  });
});
