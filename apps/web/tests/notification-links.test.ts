import assert from 'node:assert/strict';
import test from 'node:test';
import {
  presentNotification,
  notificationWorkspace,
  type StoredNotification,
} from '../src/lib/notification-presentation.js';
import {
  workspaceStep,
  type WorkspaceSelection,
} from '../src/lib/notification-workspace.js';
import { snoozeUntil } from '../src/lib/notification-snooze.js';

function stored(
  kind: string,
  payload: Record<string, unknown>,
  extra: Partial<StoredNotification> = {},
): StoredNotification {
  return {
    id: 'n',
    kind,
    state: 'unread',
    createdAt: '2026-12-28T07:52:00Z',
    snoozedUntil: null,
    muted: false,
    payload,
    ...extra,
  };
}

function href(
  kind: string,
  payload: Record<string, unknown>,
  context: StoredNotification['context'] = {},
) {
  return presentNotification(stored(kind, payload, { context }), {
    family: false,
  }).href;
}

void test('a guardian opens the page of the child the notification is about', () => {
  const context = { learnerId: 'mia' };
  assert.equal(
    href(
      'academic',
      { source: 'report_card', event: 'published', family: true },
      context,
    ),
    '/family?learnerId=mia&section=report-cards',
  );
  assert.equal(
    href(
      'workflow',
      {
        event: 'attendance.absence.recorded',
        attendanceId: 'a',
        enrollmentId: 'e',
        attendanceDate: '2026-12-29',
      },
      context,
    ),
    '/family?learnerId=mia&section=attendance',
  );
  assert.equal(
    href(
      'academic',
      {
        source: 'grade',
        event: 'released',
        evaluationId: 'v',
        classId: 'c',
        hasFeedback: false,
        family: true,
      },
      context,
    ),
    '/family/classes/c/grades?learnerId=mia',
  );
});

void test("a child's class session opens in the family's calendar", () => {
  const session = {
    event: 'calendar.event.changed',
    change: 'rescheduled',
    context: 'class_session',
    eventId: 'e',
    classId: 'c',
    startsAt: '2026-12-29T12:00:00Z',
    family: true,
  };
  assert.match(
    href('workflow', session, { learnerId: 'mia', calendarRowId: 'row' }) ?? '',
    /^\/calendar\/family\/row\?date=2026-12-\d\d$/,
  );
  // Several children share the session, so the day shows each of them.
  assert.match(
    href('workflow', session) ?? '',
    /^\/calendar\?view=day&date=2026-12-\d\d$/,
  );
});

void test('an answered referral opens the student, as this person may see them', () => {
  const answered = {
    event: 'support.referral.answered',
    itemId: 'i',
    state: 'accepted',
  };
  assert.equal(
    href('workflow', answered, { learnerId: 'mia', classId: 'c' }),
    '/teaching/classes/c/support/mia',
  );
  assert.equal(
    href('workflow', answered, { learnerId: 'mia' }),
    '/student-services?section=support&person=mia',
  );
  assert.equal(href('workflow', answered), '/teaching');
});

void test('staff open the one request in its list', () => {
  const item = { itemId: 'i', operationId: 'o' };
  assert.equal(
    href('workflow', { event: 'health.update.submitted', ...item }),
    '/enrollments?queue=health&request=i',
  );
  assert.equal(
    href('workflow', { event: 'support.referral.submitted', ...item }),
    '/student-services?section=support&request=i',
  );
  assert.equal(
    href('workflow', { event: 'custody.release.requested', ...item }),
    '/student-services?section=custody-holds&request=i',
  );
});

const learnerOf = (id: string) => ({
  organizationId: id,
  name: id,
  roles: ['guardian'],
  experiences: ['family' as const],
  operationIds: [`${id}-program`],
});

function selection(
  organizations: ReturnType<typeof learnerOf>[],
  workspace: Record<string, unknown> = {},
  grantKind = 'self',
): WorkspaceSelection {
  return {
    session: {
      context: { grantKind },
      organizations: [
        {
          organizationId: 'staff',
          name: 'staff',
          roles: ['teacher'],
          experiences: [],
          operationIds: ['staff-program'],
        },
        ...organizations,
      ],
      workspace: {
        organizationId: 'staff',
        roles: ['teacher'],
        capabilities: [],
        operationIds: ['staff-program'],
        ...workspace,
      },
    },
    contexts: [{ grantId: 'own', grantKind: 'self' }],
    operations: [{ id: 'staff-program', name: 'Staff program' }],
    operationId: '',
  } as unknown as WorkspaceSelection;
}

void test('a notification changes to the workspace it belongs to, one step at a time', () => {
  const family = { experience: 'family' as const };
  assert.deepEqual(
    workspaceStep(family, selection([learnerOf('school')], {}, 'dependent')),
    { kind: 'context', id: 'own' },
  );
  assert.deepEqual(workspaceStep(family, selection([learnerOf('school')])), {
    kind: 'organization',
    id: 'school',
  });
  const choice = workspaceStep(
    family,
    selection([learnerOf('school'), learnerOf('camp')]),
  );
  assert.equal(choice.kind, 'choose');
  // Nothing fits: the page opens and says why it is not available.
  assert.deepEqual(workspaceStep(family, selection([])), { kind: 'ready' });
  assert.deepEqual(
    workspaceStep({ operationId: 'staff-program' }, selection([])),
    { kind: 'operation', id: 'staff-program' },
  );
  assert.deepEqual(
    workspaceStep(
      { operationId: 'school-program' },
      selection([learnerOf('school')]),
    ),
    { kind: 'organization', id: 'school' },
  );
});

void test('a row links straight to its page only when that page opens here', () => {
  const card = stored(
    'academic',
    { source: 'report_card', event: 'published', family: true },
    { context: { learnerId: 'mia' } },
  );
  const from = (chosen: WorkspaceSelection) =>
    presentNotification(
      card,
      { family: false },
      (wanted) => workspaceStep(wanted, chosen).kind === 'ready',
    ).href;
  assert.equal(from(selection([learnerOf('school')])), '/notifications/n');
  assert.equal(
    from(selection([], { capabilities: ['guardian_relationship'] })),
    '/family?learnerId=mia&section=report-cards',
  );
});

void test("a person's own account and calendar open from every workspace", () => {
  const change = {
    type: 'account_signed_out_by_administrator',
    organizationId: 'elsewhere',
    revokedCount: 1,
  } as const;
  assert.deepEqual(notificationWorkspace(change, '/me/settings/security'), {});
});

void test('snoozing hides a notification and dates its return', () => {
  const now = new Date(2026, 11, 28, 22, 30);
  assert.equal(
    snoozeUntil('snooze', now)?.getTime(),
    now.getTime() + 60 * 60_000,
  );
  assert.deepEqual(
    snoozeUntil('snooze-tomorrow', now),
    new Date(2026, 11, 29, 8),
  );
  assert.equal(snoozeUntil('resume', now), null);
  const until = '2026-12-28T09:00:00Z';
  const at = (time: string) =>
    presentNotification(
      stored(
        'message',
        { source: 'private_message', threadId: 't', messageId: 'm' },
        { snoozedUntil: until },
      ),
      { family: false },
      undefined,
      Date.parse(time),
    );
  assert.equal(at('2026-12-28T08:30:00Z').snoozedUntil, until);
  assert.equal(at('2026-12-28T09:30:00Z').snoozedUntil, undefined);
  assert.equal(at('2026-12-28T09:30:00Z').occurredAt, until);
});

void test('only updates can be muted, by conversation or class', () => {
  const muting = (kind: string, payload: Record<string, unknown>) => {
    const { topic, topicState } = presentNotification(
      stored(kind, payload, { muted: true }),
      { family: false },
    );
    return [topic, topicState];
  };
  assert.deepEqual(
    muting('message', {
      source: 'private_message',
      threadId: 't',
      messageId: 'm',
    }),
    ['conversation:t', 'muted'],
  );
  const grade = {
    source: 'grade',
    evaluationId: 'v',
    classId: 'c',
    hasFeedback: false,
    family: false,
  };
  assert.deepEqual(muting('academic', { ...grade, event: 'released' }), [
    'class:c',
    'muted',
  ]);
  assert.deepEqual(muting('academic', { ...grade, event: 'missing' }), [
    undefined,
    undefined,
  ]);
});
