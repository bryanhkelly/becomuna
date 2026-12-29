import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acknowledgeConversation,
  conversationReadPlan,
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
