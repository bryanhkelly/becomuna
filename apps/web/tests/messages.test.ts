import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classTone,
  dayGroup,
  defined,
  inMailbox,
  readMailbox,
  readOnlyReason,
  recipientAudience,
  recipientSendLabel,
  replyAudience,
  sortedThreads,
  threadMatches,
  threadPreview,
  type MessageThread,
} from '../src/lib/messages.js';

const message = (body: string, isOwn: boolean, sentAt: string) => ({
  authorId: '1',
  authorName: isOwn ? 'Grace Teacher' : 'Ada Learner',
  isOwn,
  body,
  sentAt,
});

function thread(value: Partial<MessageThread> = {}): MessageThread {
  const first = message('Which clay?', false, '2026-12-28T10:00:00Z');
  return {
    threadId: 'a',
    about: null,
    subject: 'Clay',
    threadKind: 'private',
    classId: null,
    lessonId: null,
    studyGroupId: null,
    sessionRunId: null,
    state: 'open',
    lastMessageAt: first.sentAt,
    unreadCount: 0,
    canPost: true,
    canModerate: false,
    guardiansCanRead: false,
    classTitle: null,
    peerId: '1',
    peerName: 'Ada Learner',
    aboutName: null,
    messageCount: 1,
    firstMessage: first,
    lastMessage: first,
    ownMessage: null,
    followUp: false,
    markedUnread: false,
    ...value,
  };
}

void test('A message waits in Sent until someone answers it', () => {
  const own = message('Hello', true, '2026-12-28T09:00:00Z');
  const unanswered = thread({ lastMessage: own, ownMessage: own });
  assert.equal(inMailbox(unanswered, 'inbox'), false);
  assert.equal(inMailbox(unanswered, 'sent'), true);
  const answered = thread({ ownMessage: own, messageCount: 2 });
  assert.equal(inMailbox(answered, 'inbox'), true);
  assert.equal(threadPreview(answered, 'sent'), 'You: Hello');
  assert.equal(threadPreview(answered, 'inbox'), 'Ada: Which clay?');
});

void test('Marking a read message unread puts it back under Unread', () => {
  assert.equal(inMailbox(thread(), 'unread'), false);
  assert.equal(inMailbox(thread({ markedUnread: true }), 'unread'), true);
});

void test('Conversations never enter the safety mailbox, and only the team can name it', () => {
  assert.equal(inMailbox(thread({ unreadCount: 1 }), 'safety'), false);
  assert.equal(readMailbox('safety', false), 'inbox');
  assert.equal(readMailbox('safety', true), 'safety');
  assert.equal(readMailbox('drafts', true), 'inbox');
});

void test('Who can read a message is stated before it is sent', () => {
  assert.deepEqual(replyAudience(thread()), {
    audience: 'Private to you and Ada Learner.',
    sendLabel: 'Send to Ada',
    label: 'Write a reply',
  });
  assert.match(
    replyAudience(thread({ guardiansCanRead: true })).audience,
    /Guardians can read/,
  );
  assert.equal(
    replyAudience(
      thread({ threadKind: 'class_discussion', classTitle: 'Clay 1' }),
    ).audience,
    'Everyone in Clay 1 can read your reply.',
  );
  const everyone = {
    kind: 'class',
    id: 'c',
    classId: 'c',
    name: 'Clay 1',
  } as const;
  assert.equal(
    recipientAudience(everyone).title,
    'Everyone in Clay 1 will see this',
  );
  assert.equal(recipientSendLabel(everyone), 'Post to everyone in class');
  assert.equal(recipientSendLabel(undefined), 'Send');
});

void test('Search reads names, classes and subjects', () => {
  assert.ok(threadMatches(thread(), ' ada '));
  assert.ok(threadMatches(thread({ classTitle: 'Pottery' }), 'pott'));
  assert.equal(threadMatches(thread(), 'grace'), false);
});

void test('Newest comes first, grouped by day', () => {
  const now = new Date('2026-12-28T18:00:00Z');
  const older = thread({
    threadId: 'b',
    lastMessageAt: '2026-12-20T10:00:00Z',
  });
  assert.deepEqual(
    sortedThreads([older, thread()], 'inbox').map((item) => item.threadId),
    ['a', 'b'],
  );
  assert.equal(dayGroup('2026-12-28T17:59:00Z', now), 'Today');
  assert.equal(dayGroup('2026-12-20T10:00:00Z', now), 'Earlier');
  assert.equal(dayGroup(null, now), 'No messages yet');
});

void test('A conversation that cannot be answered says why', () => {
  assert.match(readOnlyReason(thread({ state: 'locked' })), /locked/);
  assert.match(readOnlyReason(thread({ state: 'closed' })), /ended/);
});

void test('Each class keeps its own tone, and empty values are left out', () => {
  const classes = [{ classId: 'x' }, { classId: 'y' }];
  assert.notEqual(classTone(classes, 'x'), classTone(classes, 'y'));
  assert.deepEqual(defined({ a: 1, b: undefined }), { a: 1 });
});
