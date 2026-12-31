import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  classifyNotification,
  notificationCategory,
  notificationEmailPurposes,
  producedNotificationCategories,
  notificationKinds,
  notificationChannelPolicy,
  notificationClass,
  notificationClasses,
  notificationPreferenceGroups,
  notificationPriority,
  notificationTitle,
  notificationTypes,
  type NotificationSubject,
} from '../src/notifications.js';

const forward = new URL('../../database/schema/forward/', import.meta.url);
const notificationMigration = new URL('0106-notification-feed.sql', forward);
/** 0109 replaces the grade producer and the email title function. */
const notificationActions = new URL('0110-notification-actions.sql', forward);

/** Forward migrations that define a function, oldest first. */
function definitions(name: string): string[] {
  return readdirSync(forward)
    .filter((entry) => entry.endsWith('.sql'))
    .sort()
    .map((entry) => readFileSync(new URL(entry, forward), 'utf8'))
    .filter((source) => source.includes(`FUNCTION becomuna_auth.${name}(`));
}

/** 0119 adds the message class function that decides email. */
const channelPolicyMigration = new URL(
  '0122-notification-channel-policy.sql',
  forward,
);

/** Function bodies that insert notifications, with their literal producer keys. */
function producers(directory: URL, file: string) {
  const source = readFileSync(new URL(file, directory), 'utf8');
  return source
    .split(/CREATE (?:OR REPLACE )?FUNCTION/i)
    .filter((body) => /INSERT INTO (?:public\.)?notifications\s*\(/i.test(body))
    .map((body) => ({
      file,
      // A producer that receives its source or event as a parameter has its own
      // test of the values it accepts.
      parameterized: /'(source|event)'\s*,\s*p_\1\b/.test(body),
      kinds: [
        ...body.matchAll(
          /notifications\s*\([^)]*\)\s*VALUES\s*\([^,]+,[^,]+,\s*'([a-z]+)'/gi,
        ),
      ].map((match) => match[1]),
      keys: [...body.matchAll(/'(source|event)'\s*,\s*'([a-z_.]+)'/g)].map(
        (match) => ({ field: match[1], value: match[2] }),
      ),
    }));
}

void test('every notification producer in a migration is in the vocabulary', () => {
  const found = [
    ...readdirSync(forward)
      .filter((file) => file.endsWith('.sql'))
      .flatMap((file) => producers(forward, file)),
  ];
  assert.ok(found.length >= 7, 'expected the known notification producers');
  const registered = Object.values(notificationTypes);
  for (const producer of found) {
    assert.ok(
      producer.keys.length > 0 || producer.parameterized,
      `${producer.file} has no producer key`,
    );
    for (const kind of producer.kinds) {
      assert.ok(
        (notificationKinds as readonly string[]).includes(kind),
        `${producer.file} writes unknown kind ${kind}`,
      );
    }
    for (const key of producer.keys) {
      assert.ok(
        registered.some(
          (definition) =>
            definition.producerKey.field === key.field &&
            definition.producerKey.value === key.value &&
            producer.kinds.every((kind) => kind === definition.kind),
        ),
        `${producer.file} writes unregistered ${key.field} ${key.value}`,
      );
    }
  }
});

void test('the achievement producer writes the registered academic sources', () => {
  const source = readFileSync(notificationMigration, 'utf8');
  for (const value of ['report_card', 'learning_credential']) {
    assert.match(source, new RegExp(`'${value}'`));
    assert.equal(
      notificationTypes[value as 'report_card' | 'learning_credential'].kind,
      'academic',
    );
  }
});

void test('stored payloads classify into typed subjects', () => {
  const id = '550e8400-e29b-41d4-a716-446655440000';
  assert.deepEqual(
    classifyNotification({
      kind: 'reminder',
      payload: {
        source: 'conference_booking',
        bookingId: id,
        eventKind: 'conference.booking.created',
      },
    }),
    { type: 'conference_booking', bookingId: id },
  );
  const excuse = classifyNotification({
    kind: 'workflow',
    payload: {
      event: 'attendance.excuse.reviewed',
      requestId: id,
      decision: 'denied',
    },
  });
  assert.deepEqual(excuse, {
    type: 'attendance_excuse_reviewed',
    requestId: id,
    decision: 'denied',
  });
  assert.equal(notificationTitle(excuse), 'Absence excuse declined');
  const message = classifyNotification({
    kind: 'message',
    payload: {
      source: 'private_class_message',
      classId: id,
      threadId: id,
      messageId: id,
    },
  });
  assert.equal(message?.type, 'private_class_message');
  assert.equal(notificationCategory(message), 'Communications');
  assert.deepEqual(
    classifyNotification({
      kind: 'academic',
      payload: { source: 'report_card', event: 'corrected', family: true },
    }),
    { type: 'report_card', event: 'corrected', family: true },
  );
});

void test('candidate absence and enrollment payloads classify', () => {
  const id = '550e8400-e29b-41d4-a716-446655440000';
  const absence = classifyNotification({
    kind: 'workflow',
    payload: {
      event: 'attendance.absence.recorded',
      attendanceId: id,
      enrollmentId: id,
      attendanceDate: '2026-12-17',
      family: true,
    },
  });
  assert.deepEqual(absence, {
    type: 'attendance_absence_recorded',
    attendanceId: id,
    attendanceDate: '2026-12-17',
  });
  const enrollment = classifyNotification({
    kind: 'workflow',
    payload: {
      event: 'enrollment.changed',
      enrollmentId: id,
      classId: id,
      state: 'withdrawn',
      family: false,
    },
  });
  assert.equal(notificationTitle(enrollment!), 'Enrollment withdrawn');
  assert.equal(
    classifyNotification({
      kind: 'workflow',
      payload: {
        event: 'enrollment.changed',
        enrollmentId: id,
        state: 'pending',
      },
    }),
    undefined,
  );
});

void test('care requests classify with their stage and nothing personal', () => {
  const id = '550e8400-e29b-41d4-a716-446655440000';
  for (const [type, definition] of [
    ['health_update_submitted', notificationTypes.health_update_submitted],
    [
      'support_referral_submitted',
      notificationTypes.support_referral_submitted,
    ],
    ['custody_release_requested', notificationTypes.custody_release_requested],
  ] as const) {
    const payload = {
      event: definition.producerKey.value,
      itemId: id,
      operationId: id,
    };
    assert.deepEqual(classifyNotification({ kind: 'workflow', payload }), {
      type,
      itemId: id,
      operationId: id,
    });
    assert.deepEqual(
      classifyNotification({
        kind: 'workflow',
        payload: { ...payload, stage: 'overdue' },
      }),
      { type, itemId: id, operationId: id, stage: 'overdue' },
    );
    assert.equal(
      classifyNotification({
        kind: 'workflow',
        payload: { ...payload, stage: 'later' },
      }),
      undefined,
    );
  }
});
void test('the grade producer writes the registered grade events', () => {
  const source = readFileSync(notificationActions, 'utf8');
  const body = source.slice(
    source.indexOf('FUNCTION becomuna_auth.notify_grade_release'),
  );
  const events = [
    ...body
      .slice(body.indexOf('v_event:=CASE'), body.indexOf('END;'))
      .matchAll(/THEN '([a-z]+)'|ELSE '([a-z]+)'/g),
  ].map((match) => match[1] ?? match[2]);
  assert.deepEqual(events.sort(), [
    'corrected',
    'feedback',
    'missing',
    'released',
  ]);
  assert.equal(notificationTypes.grade.kind, 'academic');
  assert.match(body, /'source','grade'/);
  assert.doesNotMatch(body, /'(points|level|feedback|title)',/);
});

void test('guardian gradebook access keeps the 0011 read and adds guardian authority', () => {
  const registered = readFileSync(notificationMigration, 'utf8');
  const original = readFileSync(
    new URL('0011-ws04-learning.sql', forward),
    'utf8',
  );
  const read = (source: string) => {
    const start = source.indexOf(
      'FUNCTION becomuna_auth.authorized_class_gradebook(',
    );
    return source
      .slice(start, source.indexOf('$$;', start))
      .replace(/\s+/g, ' ');
  };
  const before = read(original);
  const after = read(registered);
  assert.equal(
    after,
    before.replace(
      "'read_gradebook'))",
      "'read_gradebook') OR becomuna_auth.can_guardian_read_gradebook(ce.person_id,ce.operation_id))",
    ),
  );
  assert.match(
    registered,
    /notification_guardians\(p_subject,p_operation,'gradebook'\)/,
  );
});

void test('grade payloads classify with feedback-aware titles', () => {
  const id = '550e8400-e29b-41d4-a716-446655440000';
  const payload = {
    source: 'grade',
    evaluationId: id,
    revisionId: id,
    classId: id,
    family: true,
  };
  const released = classifyNotification({
    kind: 'academic',
    payload: { ...payload, event: 'released', hasFeedback: true },
  });
  assert.deepEqual(released, {
    type: 'grade',
    event: 'released',
    evaluationId: id,
    classId: id,
    hasFeedback: true,
    family: true,
  });
  assert.equal(notificationTitle(released), 'Grade and feedback released');
  assert.equal(
    notificationTitle(
      classifyNotification({
        kind: 'academic',
        payload: { ...payload, event: 'feedback' },
      })!,
    ),
    'New feedback',
  );
  assert.equal(
    notificationTitle(
      classifyNotification({
        kind: 'academic',
        payload: { ...payload, event: 'corrected' },
      })!,
    ),
    'Grade updated',
  );
  assert.equal(
    classifyNotification({
      kind: 'academic',
      payload: { source: 'grade', event: 'released', evaluationId: id },
    }),
    undefined,
  );
});

void test('every produced category has an email preference purpose', () => {
  // A category whose notices are all security or emergency is always emailed
  // and has no choice to hold.
  const optional = new Set(
    Object.values(notificationTypes)
      .filter(
        (definition) =>
          definition.messageClass !== 'security' &&
          definition.messageClass !== 'emergency',
      )
      .map((definition) => definition.category),
  );
  for (const category of producedNotificationCategories()) {
    if (!optional.has(category)) continue;
    assert.ok(
      Object.hasOwn(notificationEmailPurposes, category),
      `${category} has no email preference purpose`,
    );
  }
  const purposes = Object.values(notificationEmailPurposes);
  assert.equal(new Set(purposes).size, purposes.length);
  for (const purpose of purposes) assert.ok(purpose.length <= 80);
});

void test('email titles and purposes in SQL match the SDK vocabulary', () => {
  // The latest definitions of the email purpose and title functions.
  // Only the purpose function's body: a migration may also redefine other
  // notification functions that name security events.
  const bodyEnd = /\$(?:function)?\$;/;
  const purposeFile = definitions('notification_email_purpose').at(-1) ?? '';
  const purposeStart = purposeFile.lastIndexOf(
    'FUNCTION becomuna_auth.notification_email_purpose(',
  );
  const purpose = purposeFile.slice(purposeStart);
  const source = purpose.slice(0, purpose.search(bodyEnd));
  const titleSources = definitions('notification_email_title');
  const latestTitles = titleSources.at(-1) ?? '';
  const titles = latestTitles.slice(
    latestTitles.indexOf('FUNCTION becomuna_auth.notification_email_title'),
  );
  // Every earlier title branch survives the replacement.
  const previous = titleSources.at(-2) ?? '';
  const previousTitles = previous.slice(
    previous.indexOf('FUNCTION becomuna_auth.notification_email_title'),
  );
  for (const match of previousTitles
    .slice(0, previousTitles.search(bodyEnd))
    .matchAll(/THEN '([^']+)'/g))
    assert.ok(titles.includes(`THEN '${match[1]}'`), match[1]);
  const id = '550e8400-e29b-41d4-a716-446655440000';
  const startsAt = '2026-12-18T15:00:00Z';
  const subjects: NotificationSubject[] = [
    { type: 'conference_booking', bookingId: id },
    { type: 'conference_class_clash', slotId: id, startsAt },
    ...(['room', 'room_ended', 'substitute', 'replaced'] as const).map(
      (change) => ({
        type: 'session_staff_change' as const,
        change,
        classSessionId: id,
        startsAt,
      }),
    ),
    ...(['rescheduled', 'cancelled'] as const).flatMap((change) =>
      (
        [
          'appointment',
          'class_session',
          'study_group',
          'organization_event',
        ] as const
      ).map((context) => ({
        type: 'calendar_change' as const,
        change,
        context,
        eventId: id,
        classId: id,
        startsAt,
        family: false,
      })),
    ),
    {
      type: 'calendar_change',
      change: 'invited',
      context: 'organization_event',
      eventId: id,
      startsAt,
      family: false,
    },
    {
      type: 'calendar_change',
      change: 'scheduled',
      context: 'study_group',
      eventId: id,
      classId: id,
      startsAt,
      family: false,
    },
    {
      type: 'study_group_invited',
      classId: id,
      groupId: id,
      needsPermission: true,
    },
    {
      type: 'study_group_permission_requested',
      classId: id,
      groupId: id,
      learnerId: id,
    },
    { type: 'study_group_permission_granted', classId: id, groupId: id },
    ...(
      [
        'appointment',
        'class_session',
        'study_group',
        'organization_event',
      ] as const
    ).map((context) => ({
      type: 'calendar_reminder' as const,
      lead: 'P1D' as const,
      context,
      eventId: id,
      classId: id,
      startsAt,
      family: false,
    })),
    { type: 'assignment_due', assignmentId: id, classId: id, dueAt: startsAt },
    { type: 'class_starting', classId: id, startsAt, family: false },
    {
      type: 'application_waiting',
      applicationId: id,
      deploymentId: id,
      family: false,
    },
    {
      type: 'offer_ending',
      applicationId: id,
      deploymentId: id,
      offerId: id,
      endsAt: startsAt,
      family: false,
    },
    {
      type: 'work_reopened',
      assignmentId: id,
      classId: id,
      returned: true,
      submitBy: startsAt,
    },
    ...(['expiring', 'expired'] as const).map((stage) => ({
      type: 'site_compliance' as const,
      stage,
      organizationId: id,
      siteId: id,
      documentId: id,
      title: 'Fire inspection',
      expiresOn: '2027-01-15',
    })),
    ...(['ending', 'ended', 'withdrawn'] as const).map((stage) => ({
      type: 'launch_approval' as const,
      stage,
      organizationId: id,
      siteId: id,
      siteName: 'Riverside',
      endsOn: '2027-01-15',
    })),
    { type: 'attendance_excuse_reviewed', requestId: id, decision: 'approved' },
    { type: 'attendance_excuse_reviewed', requestId: id, decision: 'denied' },
    { type: 'attendance_notice_acknowledged', noticeId: id },
    { type: 'attendance_letter_sent', letterId: id },
    {
      type: 'attendance_absence_recorded',
      attendanceId: id,
      attendanceDate: '2026-12-17',
    },
    ...(
      ['active', 'withdrawn', 'transferred', 'completed', 'cancelled'] as const
    ).map((state) => ({
      type: 'enrollment_changed' as const,
      enrollmentId: id,
      state,
      family: false,
    })),
    { type: 'private_class_message', classId: id, threadId: id, messageId: id },
    { type: 'private_message', threadId: id, messageId: id },
    { type: 'message_reported', organizationId: id, reportId: id },
    { type: 'safety_alert', operationId: id, reportId: id },
    { type: 'safety_alert_reply', reportId: id },
    ...(['overdue', 'unattended'] as const).map((stage) => ({
      type: 'safety_alert' as const,
      operationId: id,
      reportId: id,
      stage,
    })),
    ...(
      [
        'health_update_submitted',
        'support_referral_submitted',
        'custody_release_requested',
      ] as const
    ).flatMap((type) => [
      { type, itemId: id, operationId: id },
      ...(['overdue', 'unattended'] as const).map((stage) => ({
        type,
        itemId: id,
        operationId: id,
        stage,
      })),
    ]),
    ...(['accepted', 'returned'] as const).map((state) => ({
      type: 'health_update_reviewed' as const,
      itemId: id,
      learnerId: id,
      state,
      family: true,
    })),
    { type: 'health_visit_recorded', itemId: id, learnerId: id },
    ...(['accepted', 'declined', 'completed'] as const).map((state) => ({
      type: 'support_referral_answered' as const,
      itemId: id,
      state,
    })),
    ...(['approved', 'declined'] as const).map((state) => ({
      type: 'custody_release_decided' as const,
      itemId: id,
      state,
    })),
    {
      type: 'class_announcement',
      classId: id,
      announcementId: id,
      family: false,
    },
    {
      type: 'organization_announcement',
      organizationId: id,
      announcementId: id,
    },
    { type: 'organization_alert', organizationId: id, alertId: id },
    { type: 'safeguarding_report', operationId: id, reportId: id },
    ...(['overdue', 'unattended'] as const).map((stage) => ({
      type: 'safeguarding_report' as const,
      operationId: id,
      reportId: id,
      stage,
    })),
    {
      type: 'admission_submitted',
      applicationId: id,
      deploymentId: id,
      operationId: id,
    },
    { type: 'prospect_asked', prospectId: id, operationId: id },
    { type: 'recognition_requested', recognitionId: id, operationId: id },
    {
      type: 'admission_decided',
      applicationId: id,
      deploymentId: id,
      decision: 'admit',
      family: false,
    },
    {
      type: 'class_seat_offered',
      reservationId: id,
      classId: id,
      family: false,
    },
    ...(['accepted', 'declined'] as const).map((state) => ({
      type: 'admission_offer_responded' as const,
      applicationId: id,
      offerId: id,
      operationId: id,
      state,
    })),
    ...(['expired', 'withdrawn'] as const).map((state) => ({
      type: 'admission_offer_changed' as const,
      applicationId: id,
      deploymentId: id,
      offerId: id,
      state,
      family: false,
    })),
    {
      type: 'admission_information_requested',
      applicationId: id,
      deploymentId: id,
      requestId: id,
      family: false,
    },
    ...(
      [
        'satisfied',
        'waived',
        'cancelled',
        'expired',
        'recognized',
        'not_recognized',
        'recognition_ended',
      ] as const
    ).map((state) => ({
      type: 'requirement_changed' as const,
      assignmentId: id,
      enrollmentId: id,
      requirementId: id,
      state,
      family: false,
    })),
    {
      type: 'assessment_scorer_appointed',
      scoringAssignmentId: id,
      administrationId: id,
      classId: id,
    },
    {
      type: 'assessment_access_granted',
      grantId: id,
      administrationId: id,
      classId: id,
    },
    { type: 'purchase_fulfilled', orderId: id },
    { type: 'purchase_refunded', orderId: id, refundId: id },
    {
      type: 'account_new_sign_in',
      sessionId: id,
      method: 'password',
      signedInAt: startsAt,
    },
    {
      type: 'account_signed_out_by_administrator',
      organizationId: id,
      revokedCount: 2,
    },
    ...(['published', 'corrected'] as const).map((event) => ({
      type: 'report_card' as const,
      event,
      family: false,
    })),
    ...(['issued', 'reissued', 'revoked'] as const).map((event) => ({
      type: 'learning_credential' as const,
      event,
      family: false,
    })),
    ...(['released', 'corrected', 'feedback', 'missing'] as const).flatMap(
      (event) =>
        [true, false].map((hasFeedback) => ({
          type: 'grade' as const,
          event,
          evaluationId: id,
          classId: id,
          hasFeedback,
          family: false,
        })),
    ),
  ];
  const covered = new Set(subjects.map((subject) => subject.type));
  assert.deepEqual(
    [...covered].sort(),
    Object.keys(notificationTypes).sort(),
    'every registered type has a sample',
  );
  for (const subject of subjects) {
    const title = notificationTitle(subject);
    assert.match(titles, new RegExp(`(?:THEN|ELSE) '${title}'`), title);
  }
  for (const [category, purpose] of Object.entries(notificationEmailPurposes)) {
    assert.match(source, new RegExp(`THEN '${purpose}'`), category);
  }
  // Security and emergency notices are always emailed, so they have no
  // preference purpose; every other producer does.
  for (const definition of Object.values(notificationTypes)) {
    const pattern = new RegExp(
      `'${definition.producerKey.value.replace(/\./g, '\\.')}'`,
    );
    if (
      definition.messageClass === 'security' ||
      definition.messageClass === 'emergency'
    ) {
      assert.doesNotMatch(source, pattern, definition.producerKey.value);
      continue;
    }
    assert.match(source, pattern, definition.producerKey.value);
  }
});

void test('calendar notices classify by context and change', () => {
  const id = '550e8400-e29b-41d4-a716-446655440000';
  const changed = classifyNotification({
    kind: 'workflow',
    payload: {
      event: 'calendar.event.changed',
      change: 'cancelled',
      context: 'class_session',
      eventId: id,
      classId: id,
      startsAt: '2026-12-18T15:00:00Z',
      family: true,
    },
  });
  assert.deepEqual(changed, {
    type: 'calendar_change',
    change: 'cancelled',
    context: 'class_session',
    eventId: id,
    classId: id,
    startsAt: '2026-12-18T15:00:00Z',
    family: true,
  });
  assert.equal(notificationTitle(changed), 'Class session cancelled');
  // One notice for several sessions says how many; one session has no count.
  const together = (sessions: unknown) => {
    const subject = classifyNotification({
      kind: 'workflow',
      payload: {
        event: 'calendar.event.changed',
        change: 'cancelled',
        context: 'class_session',
        eventId: id,
        classId: id,
        startsAt: '2026-12-18T15:00:00Z',
        sessions,
      },
    });
    return subject?.type === 'calendar_change' ? subject.sessions : null;
  };
  assert.deepEqual([4, 1, '4'].map(together), [4, undefined, undefined]);
  assert.equal(notificationCategory(changed), 'Schedule');
  const reminder = classifyNotification({
    kind: 'reminder',
    payload: {
      source: 'calendar_reminder',
      context: 'appointment',
      eventId: id,
      startsAt: '2026-12-18T15:00:00Z',
    },
  });
  assert.equal(reminder?.type, 'calendar_reminder');
  assert.ok(reminder);
  assert.equal(notificationTitle(reminder), 'Upcoming appointment');
  assert.equal('online' in reminder, false);
  // An event with Becomuna-hosted video says so; only a literal true counts.
  const online = classifyNotification({
    kind: 'reminder',
    payload: {
      source: 'calendar_reminder',
      context: 'appointment',
      eventId: id,
      startsAt: '2026-12-18T15:00:00Z',
      online: true,
    },
  });
  assert.equal(online?.type === 'calendar_reminder' && online.online, true);
  const notOnline = classifyNotification({
    kind: 'reminder',
    payload: {
      source: 'calendar_reminder',
      context: 'appointment',
      eventId: id,
      startsAt: '2026-12-18T15:00:00Z',
      online: 'yes',
    },
  });
  assert.equal(notOnline && 'online' in notOnline, false);
  // A class session notice without its class has no destination.
  assert.equal(
    classifyNotification({
      kind: 'reminder',
      payload: {
        source: 'calendar_reminder',
        context: 'class_session',
        eventId: id,
        startsAt: '2026-12-18T15:00:00Z',
      },
    }),
    undefined,
  );
});

void test('unregistered or incomplete payloads stay unclassified', () => {
  assert.equal(
    classifyNotification({ kind: 'message', payload: { source: 'other' } }),
    undefined,
  );
  assert.equal(
    classifyNotification({
      kind: 'workflow',
      payload: { event: 'attendance.excuse.reviewed', decision: 'maybe' },
    }),
    undefined,
  );
  assert.equal(
    classifyNotification({
      kind: 'reminder',
      payload: { source: 'private_class_message' },
    }),
    undefined,
  );
  assert.equal(notificationCategory(undefined), undefined);
});

void test('missing work asks for action; other grade events are routine', () => {
  const id = '550e8400-e29b-41d4-a716-446655440000';
  const grade = (event: 'released' | 'missing') =>
    classifyNotification({
      kind: 'academic',
      payload: { source: 'grade', event, evaluationId: id, classId: id },
    });
  const missing = grade('missing');
  const released = grade('released');
  assert.ok(missing && released);
  assert.equal(notificationTitle(missing), 'Missing work');
  assert.equal(notificationPriority(missing), 'action-required');
  assert.equal(notificationPriority(released), 'routine');
});

void test('the SQL message class agrees with the SDK for every type', () => {
  // The latest definition of the class function.
  const source = definitions('notification_class').at(-1) ?? '';
  const start = source.indexOf('FUNCTION becomuna_auth.notification_class');
  const body = source.slice(start, source.indexOf('$$;', start));
  for (const [type, definition] of Object.entries(notificationTypes)) {
    const at = body.indexOf(`'${definition.producerKey.value}'`);
    assert.ok(at > 0, `${type} has no class in SQL`);
    const rest = body.slice(at);
    if (type === 'grade') {
      assert.match(
        rest,
        /^'grade' THEN\s+CASE WHEN p_payload->>'event'='missing' THEN 'action_required' ELSE 'activity' END/,
      );
      continue;
    }
    const match = /THEN '([a-z_]+)'/.exec(rest);
    assert.equal(match?.[1], definition.messageClass, type);
  }
  const id = '550e8400-e29b-41d4-a716-446655440000';
  const grade = (event: 'released' | 'missing') =>
    ({
      type: 'grade',
      event,
      evaluationId: id,
      classId: id,
      hasFeedback: false,
      family: false,
    }) as const;
  assert.equal(notificationClass(grade('missing')), 'action_required');
  assert.equal(notificationClass(grade('released')), 'activity');
});

void test('the channel policy follows the standard', () => {
  for (const messageClass of notificationClasses) {
    const policy = notificationChannelPolicy[messageClass];
    assert.equal(policy.inApp, 'always');
    if (messageClass === 'security' || messageClass === 'emergency') {
      assert.equal(policy.email, 'always');
      assert.equal(policy.quietHours, 'override');
      assert.equal(policy.afterReadInApp, 'send');
    }
  }
  assert.equal(notificationChannelPolicy.transactional.email, 'always');
  assert.equal(notificationChannelPolicy.transactional.push, 'never');
  assert.equal(notificationChannelPolicy.action_required.email, 'default_on');
  assert.equal(notificationChannelPolicy.activity.email, 'opt_in');
  assert.equal(notificationChannelPolicy.activity.afterReadInApp, 'skip');
  // The SQL claim waits the same time before activity email.
  const source = readFileSync(channelPolicyMigration, 'utf8');
  assert.match(
    source,
    new RegExp(
      `interval '${notificationChannelPolicy.activity.emailGraceMinutes} minutes'`,
    ),
  );
});

void test('preference rows cover every class and optional email has a purpose', () => {
  const groups = notificationPreferenceGroups();
  assert.deepEqual(
    groups.map((group) => group.id),
    [
      'security',
      'emergency',
      'action_required',
      'activity:Learning',
      'activity:Communications',
      'transactional',
    ],
  );
  for (const group of groups) {
    const rule = notificationChannelPolicy[group.messageClass].email;
    assert.equal(
      group.emailPurpose !== undefined,
      rule === 'default_on' || rule === 'opt_in',
      group.id,
    );
  }
  const alerts = groups.find((group) => group.id === 'action_required');
  assert.deepEqual(alerts?.categories, [
    'Learning',
    'Communications',
    'Schedule',
  ]);
  const records = groups.find((group) => group.id === 'transactional');
  assert.deepEqual(records?.categories, ['Learning', 'Schedule', 'Commercial']);
});
