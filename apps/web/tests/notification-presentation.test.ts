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
      snoozedUntil: null,
      muted: false,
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
      snoozedUntil: null,
      muted: false,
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

void test('a guardian is told which child an attendance letter is about', () => {
  const letter = { event: 'attendance.letter.sent', letterId: 'l' };
  const shown = present('workflow', letter, { learnerName: 'Mia' });
  assert.equal(shown.title, 'Attendance letter: Mia');
  assert.equal(shown.body, 'The school sent a letter about Mia’s absences.');
  assert.match(present('workflow', letter).body, /a learner you support/);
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

void test('a notice about a learner names them, and stays general without a name', () => {
  const named = (
    kind: string,
    payload: Record<string, unknown>,
    context: StoredNotification['context'],
  ) => [present(kind, payload, context), present(kind, payload)];
  const learnerName = 'Ada';
  const [report, plainReport] = named(
    'academic',
    { source: 'report_card', event: 'published', family: true },
    { learnerName, className: 'Pottery' },
  );
  assert.equal(report?.title, 'Report card published for Ada');
  assert.equal(report?.body, 'A report card for Ada changed in Pottery.');
  assert.equal(plainReport?.title, 'Report card published');
  const [credential] = named(
    'academic',
    { source: 'learning_credential', event: 'issued', family: true },
    { learnerName, title: 'Kiln safety' },
  );
  assert.equal(credential?.title, 'Credential issued for Ada: Kiln safety');
  const [referral, plainReferral] = named(
    'workflow',
    { event: 'support.referral.answered', itemId: 'r', state: 'completed' },
    { learnerName },
  );
  assert.equal(referral?.title, 'Support referral completed: Ada');
  assert.equal(
    plainReferral?.body,
    'The support you referred a student for is complete.',
  );
  const [custody] = named(
    'workflow',
    { event: 'custody.release.decided', itemId: 'r', state: 'declined' },
    { learnerName },
  );
  assert.equal(custody?.title, 'Custody hold kept: Ada');
  assert.equal(
    custody?.body,
    'A colleague declined. The custody hold on Ada stays in effect.',
  );
  const [session, plainSession] = named(
    'workflow',
    {
      event: 'calendar.event.changed',
      change: 'cancelled',
      context: 'class_session',
      eventId: 'e',
      classId: 'c',
      startsAt: '2026-12-31T15:00:00Z',
      family: true,
    },
    { learnerName, className: 'Pottery' },
  );
  // A cancelled session says which one: the learner has several.
  assert.match(
    session?.body ?? '',
    /^A session of Pottery for Ada on .*Dec(ember)? 31.* was cancelled\.$/,
  );
  assert.match(
    plainSession?.body ?? '',
    /^A class session for a learner you support on .*31.* was cancelled\.$/,
  );
  const [together] = named(
    'workflow',
    {
      event: 'calendar.event.changed',
      change: 'rescheduled',
      context: 'class_session',
      eventId: 'e',
      classId: 'c',
      startsAt: '2026-12-31T15:00:00Z',
      sessions: 4,
    },
    { className: 'Pottery' },
  );
  assert.match(
    together?.body ?? '',
    /^4 Pottery sessions moved\. The first is now /,
  );
});

void test('a change of who runs a session says what to do and opens it', () => {
  const change = (value: string) =>
    presentNotification(
      {
        id: 'n',
        kind: 'workflow',
        state: 'unread',
        createdAt: '2026-12-28T07:52:00Z',
        snoozedUntil: null,
        muted: false,
        payload: {
          event: 'session.staff.changed',
          change: value,
          classSessionId: 's',
          startsAt: '2027-01-18T18:00:00Z',
        },
      },
      { family: false },
    );
  assert.equal(change('room').href, '/sessions/s');
  assert.match(change('room').body, /take attendance/);
  assert.equal(change('substitute').href, '/sessions/s');
  assert.equal(change('room_ended').href, '/facilitation');
  assert.match(change('replaced').body, /in your place/);
});

void test('earlier learning is told to the learner, their family and staff', () => {
  const decided = (state: string, family: boolean) =>
    present(
      'workflow',
      {
        event: 'requirement.changed',
        assignmentId: 'a',
        enrollmentId: 'e',
        requirementId: 'r',
        state,
        family,
      },
      family ? { learnerName: 'Tobi' } : undefined,
    );
  assert.deepEqual(decided('recognized', false), {
    title: 'Earlier learning recognized',
    body: 'Learning you did elsewhere now counts toward a requirement.',
  });
  assert.match(decided('not_recognized', true).body ?? '', /of Tobi/);
  assert.equal(
    present('workflow', {
      event: 'requirement.recognition.requested',
      recognitionId: 'g',
      operationId: 'o',
    }).title,
    'Earlier learning to look at',
  );
});
