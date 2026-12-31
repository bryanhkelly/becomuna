import type { Principal } from '../../foundation/context.js';
import type { Sql } from '../../foundation/database.js';
import { instant } from '../../foundation/http.js';
import * as read from './notification-context-repository.js';
import type { NotificationRow } from './repository.js';

/** Shown beside a notification in the app; never stored, emailed or pushed. */
export interface NotificationContext {
  /** Who wrote, asked or reported. */
  personName?: string;
  /** Whom it is about: a first name for a guardian, a full name for staff. */
  learnerName?: string;
  className?: string;
  /** The conversation, announcement, event, work, program or group. */
  title?: string;
  /** The start of what was written. */
  preview?: string;
  /** The day an absence request is about. */
  day?: string;
  startsAt?: string;
  endsAt?: string;
  /** The one learner whose page this opens. */
  learnerId?: string;
  /** The class it is read in, when the notice names none itself. */
  classId?: string;
  /** The session in the family's calendar, for one child. */
  calendarRowId?: string;
}

/** The name a conversation shows for someone it does not name. */
const unnamedParticipant = 'Participant';
const previewLength = 140;
const inboxPage = 100;
/** Conversations beyond this many pages keep the general text. */
const inboxPages = 5;

function text(row: NotificationRow, key: string): string | undefined {
  const value = row.payload[key];
  return typeof value === 'string' && value ? value : undefined;
}

/** What produced the notification: a payload carries a source or an event. */
function producer(row: NotificationRow): string {
  return text(row, 'source') ?? text(row, 'event') ?? '';
}

function idsOf(rows: NotificationRow[], key: string): string[] {
  return [
    ...new Set(
      rows.flatMap((row) => {
        const id = text(row, key);
        return id ? [id] : [];
      }),
    ),
  ];
}

/** Written text on one line, cut at a word. */
export function previewOf(body: string): string {
  const line = body.replace(/\s+/g, ' ').trim();
  const characters = [...line];
  if (characters.length <= previewLength) return line;
  const cut = characters.slice(0, previewLength).join('');
  return `${cut.replace(/\s+\S{0,20}$/, '')}\u2026`;
}

/** The uuid just before one, to start a keyset page exactly at it. */
export function uuidBefore(id: string): string {
  const value = BigInt(`0x${id.replaceAll('-', '')}`);
  const hex = (value > 0n ? value - 1n : 0n).toString(16).padStart(32, '0');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

/** Drops what could not be read, so an absent name is an absent property. */
function known(values: {
  [K in keyof NotificationContext]?: string | null | undefined;
}): NotificationContext {
  return Object.fromEntries(
    Object.entries(values).filter(([, value]) => Boolean(value)),
  );
}

/**
 * What a page of notifications is about, read now with the reader's own
 * access: someone who may open a thing is told what it is. A payload holds
 * only ids, so a name follows a rename and disappears with the reader's
 * access. The one exception is the reply to a child's own safety alert, which
 * is never described: the child may share a screen with whoever it is about.
 */
export async function notificationContexts(
  sql: Sql,
  principal: Principal,
  rows: NotificationRow[],
): Promise<Map<string, NotificationContext>> {
  const found = new Map<string, NotificationContext>();
  const actor = [principal.sessionId, principal.digest] as const;
  // Session commands belong to the person, not to someone they represent.
  const self = principal.representedPersonId === principal.actorPersonId;

  const from = (...producers: string[]) =>
    rows.filter((row) => producers.includes(producer(row)));
  const describe = <T>(
    about: NotificationRow[],
    key: string,
    items: T[],
    idOf: (item: T) => string,
    context: (item: T) => NotificationContext,
  ) => {
    const byId = new Map(items.map((item) => [idOf(item), item]));
    for (const row of about) {
      const item = byId.get(text(row, key) ?? '');
      if (item) {
        found.set(row.id, { ...found.get(row.id), ...context(item) });
      }
    }
  };
  /** Staff reads take one operation, organization or class at a time. */
  const eachScope = async <T extends { id: string }>(
    about: NotificationRow[],
    scope: string,
    key: string,
    load: (scopeId: string, ids: string[]) => Promise<T[]>,
    context: (item: T) => NotificationContext,
  ) => {
    for (const scopeId of idsOf(about, scope)) {
      const within = about.filter((row) => text(row, scope) === scopeId);
      const items = await load(scopeId, idsOf(within, key));
      describe(within, key, items, (item) => item.id, context);
    }
  };

  const inClass = rows.filter((row) => text(row, 'classId'));
  if (inClass.length) {
    describe(
      inClass,
      'classId',
      (await read.classNames(sql, idsOf(inClass, 'classId'))).rows,
      (item) => item.class_id,
      (item) => known({ className: item.title }),
    );
  }

  const messages = from('private_message', 'private_class_message');
  if (self && messages.length) {
    const wanted = new Set(idsOf(messages, 'threadId'));
    const threads: Awaited<ReturnType<typeof read.conversations>>['rows'] = [];
    let after: string | null = null;
    for (let page = 0; page < inboxPages && wanted.size; page += 1) {
      const listed: typeof threads = (
        await read.conversations(sql, actor, inboxPage, after)
      ).rows;
      threads.push(...listed.filter((item) => wanted.delete(item.thread_id)));
      after = listed.at(-1)?.thread_id ?? null;
      if (listed.length < inboxPage) break;
    }
    describe(
      messages,
      'threadId',
      threads,
      (item) => item.thread_id,
      (item) =>
        known({
          personName:
            item.peer_name === unnamedParticipant ? null : item.peer_name,
          className: item.class_title,
          title: item.subject,
        }),
    );
    const open = new Set(threads.map((item) => item.thread_id));
    const readable = messages.flatMap((row) => {
      const threadId = text(row, 'threadId');
      const messageId = text(row, 'messageId');
      return threadId && messageId && open.has(threadId)
        ? [{ threadId, messageId, before: uuidBefore(messageId) }]
        : [];
    });
    if (readable.length) {
      describe(
        messages,
        'messageId',
        (await read.messages(sql, actor, readable)).rows,
        (item) => item.message_id,
        (item) => known({ preview: previewOf(item.body) }),
      );
    }
  }

  const announcements = from('class_announcement');
  if (self && announcements.length) {
    describe(
      announcements,
      'announcementId',
      (
        await read.announcements(
          sql,
          actor,
          idsOf(announcements, 'announcementId'),
        )
      ).rows,
      (item) => item.announcement_id,
      (item) =>
        known({
          personName: item.author_name,
          className: item.class_title,
          title: item.title,
          preview: previewOf(item.body),
        }),
    );
  }

  const wider = from('organization_announcement');
  if (self && wider.length) {
    describe(
      wider,
      'announcementId',
      (
        await read.organizationAnnouncements(
          sql,
          actor,
          idsOf(wider, 'announcementId'),
        )
      ).rows,
      (item) => item.announcement_id,
      (item) => known({ title: item.title, preview: previewOf(item.body) }),
    );
  }

  const alerts = from('organization_alert');
  if (alerts.length) {
    describe(
      alerts,
      'alertId',
      (await read.organizationAlerts(sql, idsOf(alerts, 'alertId'))).rows,
      (item) => item.alert_id,
      (item) => known({ title: item.title, preview: previewOf(item.body) }),
    );
  }

  const events = rows.filter((row) =>
    ['appointment', 'organization_event'].includes(text(row, 'context') ?? ''),
  );
  if (events.length) {
    describe(
      events,
      'eventId',
      (await read.eventTitles(sql, idsOf(events, 'eventId'))).rows,
      (item) => item.event_id,
      (item) => known({ title: item.title }),
    );
  }

  const assignments = from('assignment_due', 'work_reopened');
  if (assignments.length) {
    describe(
      assignments,
      'assignmentId',
      (
        await read.assignmentTitles(
          sql,
          idsOf(assignments, 'classId'),
          idsOf(assignments, 'assignmentId'),
        )
      ).rows,
      (item) => item.assignment_id,
      (item) => known({ title: item.title }),
    );
  }

  const grades = from('grade');
  if (grades.length) {
    describe(
      grades,
      'evaluationId',
      (
        await read.gradedWork(
          sql,
          idsOf(grades, 'classId'),
          idsOf(grades, 'evaluationId'),
        )
      ).rows,
      (item) => item.evaluation_id,
      (item) =>
        known({
          title: item.title,
          learnerName: item.learner_name,
          learnerId: item.learner_id,
        }),
    );
  }

  const aboutChild = from(
    'attendance.letter.sent',
    'health.update.reviewed',
    'health.visit.recorded',
    'study_group.permission.requested',
  );
  if (aboutChild.length) {
    describe(
      aboutChild,
      'learnerId',
      (await read.learners(sql, idsOf(aboutChild, 'learnerId'))).rows,
      (item) => item.person_id,
      (item) => known({ learnerName: item.given_name }),
    );
  }

  const learnerNotices = [
    ...from(
      'report_card',
      'learning_credential',
      'support.referral.answered',
      'custody.release.decided',
    ),
    ...rows.filter(
      (row) =>
        text(row, 'context') === 'class_session' &&
        row.payload['family'] === true,
    ),
  ];
  if (learnerNotices.length) {
    const named = await read.readUnlessRefused(sql, () =>
      read.notificationLearners(
        sql,
        learnerNotices.map((row) => row.id),
      ),
    );
    for (const item of named) {
      found.set(item.notification_id, {
        ...found.get(item.notification_id),
        ...known({
          learnerName: item.learner_name,
          title: item.title,
          className: item.class_title,
          learnerId: item.learner_id,
          classId: item.class_id,
          calendarRowId: item.calendar_row_id,
        }),
      });
    }
  }

  const absences = from('attendance.absence.recorded');
  if (absences.length) {
    describe(
      absences,
      'attendanceId',
      (
        await read.absences(
          sql,
          idsOf(absences, 'attendanceId').map((attendanceId) => ({
            attendanceId,
            before: uuidBefore(attendanceId),
          })),
        )
      ).rows,
      (item) => item.attendance_id,
      (item) =>
        known({
          learnerName: item.learner_name,
          learnerId: item.learner_id,
        }),
    );
  }

  const enrollments = from('enrollment.changed', 'requirement.changed');
  if (enrollments.length) {
    describe(
      enrollments,
      'enrollmentId',
      (await read.enrollments(sql, idsOf(enrollments, 'enrollmentId'))).rows,
      (item) => item.enrollment_id,
      (item) =>
        known({
          learnerName: item.learner_name,
          learnerId: item.learner_id,
          title: item.program,
        }),
    );
  }

  const excuses = from('attendance.excuse.reviewed');
  const notices = from('attendance.notice.acknowledged');
  if (excuses.length || notices.length) {
    const { rows: requests } = await read.attendanceRequests(sql, [
      ...idsOf(excuses, 'requestId'),
      ...idsOf(notices, 'noticeId'),
    ]);
    for (const [about, key] of [
      [excuses, 'requestId'],
      [notices, 'noticeId'],
    ] as const) {
      describe(
        about,
        key,
        requests,
        (item) => item.id,
        (item) =>
          known({
            learnerName: item.learner_name,
            learnerId: item.learner_id,
            day: item.day,
          }),
      );
    }
  }

  const conferences = from('conference_booking');
  if (conferences.length) {
    describe(
      conferences,
      'bookingId',
      (await read.conferences(sql, idsOf(conferences, 'bookingId'))).rows,
      (item) => item.booking_id,
      (item) =>
        known({
          title: item.title,
          learnerName: item.learner_name,
          startsAt: instant(item.starts_at),
        }),
    );
  }

  const decisions = from(
    'admission.decided',
    'admission.offer.changed',
    'admission.information.requested',
    'application_waiting',
    'offer_ending',
  );
  if (decisions.length) {
    describe(
      decisions,
      'applicationId',
      (await read.familyApplications(sql, idsOf(decisions, 'applicationId')))
        .rows,
      (item) => item.application_id,
      (item) => known({ learnerName: item.learner_name, title: item.program }),
    );
  }

  const seats = from('class.seat.offered');
  if (seats.length) {
    describe(
      seats,
      'reservationId',
      await read.seatOffers(sql, idsOf(seats, 'reservationId')),
      (item) => item.reservation_id,
      (item) =>
        known({
          title: item.class_title,
          learnerId: item.learner_id,
          learnerName: item.learner_name,
          endsAt: instant(item.expires_at),
        }),
    );
  }

  const applications = from(
    'admission.application.submitted',
    'admission.offer.responded',
  );
  const reviewed = applications.flatMap((row) => {
    const operationId = text(row, 'operationId');
    const itemId = text(row, 'applicationId');
    return operationId && itemId ? [{ operationId, itemId }] : [];
  });
  if (reviewed.length) {
    describe(
      applications,
      'applicationId',
      (await read.reviewedApplications(sql, reviewed)).rows,
      (item) => item.application_id,
      (item) => known({ learnerName: item.learner_name, title: item.program }),
    );
  }

  await eachScope(
    from('health.update.submitted'),
    'operationId',
    'itemId',
    (operationId, ids) =>
      read.readUnlessRefused(sql, () =>
        read.healthUpdates(sql, operationId, ids),
      ),
    (item) => known({ learnerName: item.learner_name }),
  );
  if (!self) return found;

  for (const [about, load] of [
    [
      from('study_group.invited', 'study_group.permission.granted'),
      read.studyGroups,
    ],
    [from('study_group.permission.requested'), read.familyStudyGroups],
  ] as const) {
    for (const classId of idsOf(about, 'classId')) {
      describe(
        about,
        'groupId',
        await read.readUnlessRefused(sql, () => load(sql, actor, classId)),
        (item) => item.group_id,
        (item) => known({ title: item.title }),
      );
    }
  }
  await eachScope(
    from('custody.release.requested'),
    'operationId',
    'itemId',
    (operationId, ids) =>
      read.readUnlessRefused(sql, () =>
        read.custodyRequests(sql, actor, operationId, ids),
      ),
    (item) =>
      known({ learnerName: item.learner_name, personName: item.requested_by }),
  );
  await eachScope(
    from('safety_alert'),
    'operationId',
    'reportId',
    (operationId, ids) =>
      read.readUnlessRefused(sql, () =>
        read.safetyAlerts(sql, actor, operationId, ids),
      ),
    (item) => known({ learnerName: item.learner_name }),
  );
  await eachScope(
    from('message.reported'),
    'organizationId',
    'reportId',
    (organizationId, ids) =>
      read.readUnlessRefused(sql, () =>
        read.messageReports(sql, actor, organizationId, ids),
      ),
    (item) =>
      known({
        personName: item.reporter_name,
        title: item.author_name,
        preview: previewOf(item.body),
      }),
  );
  return found;
}
