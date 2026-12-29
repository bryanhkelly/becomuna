import assert from 'node:assert/strict';
import test from 'node:test';
import {
  presentNotification,
  type StoredNotification,
} from '../src/lib/notification-presentation.js';

function present(
  kind: string,
  payload: Record<string, unknown>,
  context?: StoredNotification['context'],
) {
  const { title, body } = presentNotification(
    {
      id: 'n',
      kind,
      state: 'unread',
      createdAt: '2026-12-28T07:52:00Z',
      payload,
      ...(context ? { context } : {}),
    },
    { family: false },
  );
  return { title, body };
}

const privateMessage = {
  source: 'private_message',
  threadId: 't',
  messageId: 'm',
};

void test('a message says who wrote and in which conversation', () => {
  assert.deepEqual(
    present('message', privateMessage, {
      personName: 'Theo Marsh',
      title: 'Boots',
    }),
    {
      title: 'New message from Theo Marsh',
      body: 'In your conversation “Boots”.',
    },
  );
  assert.deepEqual(
    present(
      'message',
      { ...privateMessage, source: 'private_class_message', classId: 'c' },
      { personName: 'Theo Marsh', className: 'Algebra', title: 'Homework' },
    ),
    {
      title: 'New message from Theo Marsh',
      body: 'In your Algebra conversation “Homework”.',
    },
  );
});

void test('a notification without names still says what happened', () => {
  const generic = {
    title: 'New message',
    body: 'Someone sent you a private message.',
  };
  assert.deepEqual(present('message', privateMessage, {}), generic);
  assert.deepEqual(present('message', privateMessage), generic);
});

void test('announcements, assignments and grades name the work and class', () => {
  assert.deepEqual(
    present(
      'announcement',
      { source: 'class_announcement', classId: 'c', announcementId: 'a' },
      {
        personName: 'Theo Marsh',
        className: 'Algebra',
        title: 'Bring a ruler',
      },
    ),
    {
      title: 'New class announcement: Bring a ruler',
      body: 'Theo Marsh posted this in Algebra.',
    },
  );
  const grade = {
    source: 'grade',
    event: 'released',
    evaluationId: 'e',
    classId: 'c',
  };
  assert.deepEqual(
    present('academic', grade, { className: 'Algebra', title: 'Essay 1' }),
    {
      title: 'Grade released: Essay 1',
      body: 'A new grade is available in Algebra.',
    },
  );
  assert.deepEqual(
    present(
      'academic',
      { ...grade, family: true },
      { personName: 'Mia Marsh', title: 'Essay 1' },
    ),
    {
      title: 'Grade released: Essay 1',
      body: 'A new grade is available for Mia Marsh.',
    },
  );
});

void test('safety notices say what to do and never use a name', () => {
  for (const [kind, source] of [
    ['safety', 'safety_alert'],
    ['message', 'safety_alert_reply'],
  ] as const) {
    const shown = present(
      kind,
      { source, operationId: 'o', reportId: 'r' },
      { personName: 'Mia Marsh', className: 'Algebra', title: 'Boots' },
    );
    assert.doesNotMatch(JSON.stringify(shown), /Mia|Algebra|Boots|workspace/);
  }
});

void test('a reply to a child who asked for help does not say so', () => {
  const shown = present('message', {
    source: 'safety_alert_reply',
    reportId: 'r',
  });
  assert.deepEqual(shown, {
    title: 'New message',
    body: 'You have a new reply.',
  });
});
