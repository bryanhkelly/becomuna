import assert from 'node:assert/strict';
import test from 'node:test';
import { studyGroupPostMessages } from '../src/lib/study-group-posts.js';

void test('a hidden study group post never shows its text', () => {
  const [visible, hidden] = studyGroupPostMessages([
    {
      postId: 'a',
      authorName: 'Ana',
      isOwn: true,
      body: 'Meet at the library.',
      createdAt: '2026-12-01T10:00:00.000Z',
      hidden: false,
    },
    {
      postId: 'b',
      authorName: 'Ben',
      isOwn: false,
      body: 'Something inappropriate',
      createdAt: '2026-12-01T11:00:00.000Z',
      hidden: true,
    },
  ]);
  assert.equal(visible?.body, 'Meet at the library.');
  assert.equal(visible?.sentAt, '2026-12-01T10:00:00.000Z');
  assert.equal(hidden?.hidden, true);
  assert.equal(hidden?.body, 'Post hidden by a facilitator.');
});
