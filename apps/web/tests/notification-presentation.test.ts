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

void test('a message shows who wrote, what, and in which conversation', () => {
  const context = {
    personName: 'Theo Marsh',
    className: 'Algebra',
    title: 'Boots',
    preview: 'Can Mia bring her boots?',
  };
  const item = presentNotification(
    {
      id: 'n',
      kind: 'message',
      state: 'unread',
      createdAt: '2026-12-28T07:52:00Z',
      payload: {
        ...privateMessage,
        source: 'private_class_message',
        classId: 'c',
      },
      context,
    },
    { family: false },
  );
  assert.equal(item.title, 'Theo Marsh: “Can Mia bring her boots?”');
  assert.equal(item.body, 'Conversation: Boots · Algebra');
  assert.deepEqual(item.sender, { name: 'Theo Marsh' });
  assert.equal(item.groupKey, 'conversation:t');
  assert.equal(
    present('message', privateMessage, { personName: 'Theo Marsh' }).title,
    'New message from Theo Marsh',
  );
});

void test('a guardian is told which child and which day', () => {
  const absence = {
    event: 'attendance.absence.recorded',
    attendanceId: 'a',
    enrollmentId: 'e',
    attendanceDate: '2026-12-29',
  };
  const shown = present('workflow', absence, { learnerName: 'Mia' });
  assert.equal(shown.title, 'Mia was marked absent');
  assert.match(shown.body, /29/);
  assert.match(present('workflow', absence).body, /A learner you support/);
  assert.equal(
    present(
      'workflow',
      { event: 'health.visit.recorded', itemId: 'i', learnerId: 'l' },
      { learnerName: 'Mia' },
    ).title,
    'Health visit recorded: Mia',
  );
});

void test('staff who can open a request are told who asked and about whom', () => {
  assert.deepEqual(
    present(
      'workflow',
      { event: 'custody.release.requested', itemId: 'i', operationId: 'o' },
      { personName: 'Grace Lee', learnerName: 'Mia Marsh' },
    ),
    {
      title: 'Custody hold request to review: Mia Marsh',
      body: 'Grace Lee asked to lift the custody hold on Mia Marsh. A second person must check the evidence.',
    },
  );
  assert.deepEqual(
    present(
      'safety',
      { source: 'safety_alert', operationId: 'o', reportId: 'r' },
      { learnerName: 'Mia Marsh' },
    ),
    {
      title: 'Safety alert needs attention: Mia Marsh',
      body: 'Mia Marsh asked for help. Open the alert now.',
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
      { learnerName: 'Mia', title: 'Essay 1' },
    ),
    {
      title: 'Grade released for Mia: Essay 1',
      body: 'A new grade is available for Mia.',
    },
  );
});

void test('a reply to a child who asked for help does not say so', () => {
  const shown = present(
    'message',
    { source: 'safety_alert_reply', reportId: 'r' },
    { personName: 'Theo Marsh', preview: 'We are here' },
  );
  assert.deepEqual(shown, {
    title: 'New message',
    body: 'You have a new reply.',
  });
});
