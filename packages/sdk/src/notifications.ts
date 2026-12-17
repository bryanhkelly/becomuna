/**
 * The notification vocabulary. A stored notification has a coarse `kind`
 * (the database constraint) and a payload whose `source` or `event` names the
 * business event that produced it. This module is the one place that maps
 * those producer payloads to a typed subject, a display category and a title.
 *
 * Every producer in the database must have an entry here; the SDK test reads
 * the forward migrations and fails when a producer emits an unlisted source or
 * event. Destinations are application routes and stay in the application.
 */

/** Values allowed by the `notifications_kind_allowed` constraint. */
export const notificationKinds = [
  'announcement',
  'reminder',
  'message',
  'workflow',
  'academic',
  'safety',
  'other',
] as const;
export type NotificationKind = (typeof notificationKinds)[number];

/** The categories the Brentwood notification feed presents. */
export const notificationCategories = [
  'Learning',
  'Communications',
  'Schedule',
  'Community',
  'Operations',
  'Commercial',
  'Account & security',
  'Product updates',
] as const;
export type NotificationCategory = (typeof notificationCategories)[number];

export type NotificationSubject =
  | { type: 'conference_booking'; bookingId: string }
  | {
      type: 'calendar_change';
      change: 'rescheduled' | 'cancelled' | 'invited';
      context: CalendarNotificationContext;
      eventId: string;
      classId?: string;
      startsAt: string;
      family: boolean;
    }
  | {
      type: 'calendar_reminder';
      /** ISO 8601 lead time: one day (`P1D`) or one hour (`PT1H`). */
      lead: CalendarReminderLead;
      context: CalendarNotificationContext;
      eventId: string;
      classId?: string;
      startsAt: string;
      family: boolean;
    }
  | {
      type: 'attendance_excuse_reviewed';
      requestId: string;
      decision: 'approved' | 'denied';
    }
  | { type: 'attendance_notice_acknowledged'; noticeId: string }
  | {
      type: 'attendance_absence_recorded';
      attendanceId: string;
      attendanceDate: string;
    }
  | {
      type: 'enrollment_changed';
      enrollmentId: string;
      classId?: string;
      state: EnrollmentNotificationState;
      family: boolean;
    }
  | {
      type: 'private_class_message';
      classId: string;
      threadId: string;
      messageId: string;
    }
  | {
      type: 'report_card';
      event: 'published' | 'corrected';
      family: boolean;
    }
  | {
      type: 'learning_credential';
      event: 'issued' | 'reissued' | 'revoked';
      family: boolean;
    }
  | { type: 'purchase_fulfilled'; orderId: string }
  | { type: 'purchase_refunded'; orderId: string; refundId: string }
  | {
      type: 'grade';
      event: 'released' | 'corrected' | 'feedback' | 'missing';
      evaluationId: string;
      classId: string;
      hasFeedback: boolean;
      family: boolean;
    };
export type NotificationType = NotificationSubject['type'];

const calendarContexts = [
  'appointment',
  'class_session',
  'organization_event',
] as const;
/** What a calendar notice is about. */
export type CalendarNotificationContext = (typeof calendarContexts)[number];

const calendarReminderLeads = ['P1D', 'PT1H'] as const;
/** Reminder lead times: one day (in-app and email) and one hour (in-app). */
export type CalendarReminderLead = (typeof calendarReminderLeads)[number];

const enrollmentStates = [
  'active',
  'withdrawn',
  'transferred',
  'completed',
  'cancelled',
] as const;
export type EnrollmentNotificationState = (typeof enrollmentStates)[number];

export type NotificationPriority = 'routine' | 'action-required';

export interface NotificationTypeDefinition {
  kind: NotificationKind;
  /** The payload `source` or `event` value the producer writes. */
  producerKey: { field: 'source' | 'event'; value: string };
  category: NotificationCategory;
  priority: NotificationPriority;
}

export const notificationTypes: Readonly<
  Record<NotificationType, NotificationTypeDefinition>
> = {
  conference_booking: {
    kind: 'reminder',
    producerKey: { field: 'source', value: 'conference_booking' },
    category: 'Schedule',
    priority: 'routine',
  },
  calendar_change: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'calendar.event.changed' },
    category: 'Schedule',
    priority: 'action-required',
  },
  calendar_reminder: {
    kind: 'reminder',
    producerKey: { field: 'source', value: 'calendar_reminder' },
    category: 'Schedule',
    priority: 'routine',
  },
  attendance_excuse_reviewed: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'attendance.excuse.reviewed' },
    category: 'Learning',
    priority: 'routine',
  },
  attendance_notice_acknowledged: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'attendance.notice.acknowledged' },
    category: 'Learning',
    priority: 'routine',
  },
  attendance_absence_recorded: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'attendance.absence.recorded' },
    category: 'Learning',
    priority: 'action-required',
  },
  enrollment_changed: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'enrollment.changed' },
    category: 'Learning',
    priority: 'routine',
  },
  private_class_message: {
    kind: 'message',
    producerKey: { field: 'source', value: 'private_class_message' },
    category: 'Communications',
    priority: 'routine',
  },
  report_card: {
    kind: 'academic',
    producerKey: { field: 'source', value: 'report_card' },
    category: 'Learning',
    priority: 'routine',
  },
  learning_credential: {
    kind: 'academic',
    producerKey: { field: 'source', value: 'learning_credential' },
    category: 'Learning',
    priority: 'routine',
  },
  grade: {
    kind: 'academic',
    producerKey: { field: 'source', value: 'grade' },
    category: 'Learning',
    priority: 'routine',
  },
  purchase_fulfilled: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'purchase.fulfilled' },
    category: 'Commercial',
    priority: 'routine',
  },
  purchase_refunded: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'purchase.refunded' },
    category: 'Commercial',
    priority: 'routine',
  },
};

/**
 * The `communication_preferences` purpose that holds a person's email choice
 * for each notification category with registered producers. In-app
 * notifications are not optional.
 */
export const notificationEmailPurposes = {
  Learning: 'learning',
  Communications: 'communications',
  Schedule: 'schedule',
  Commercial: 'purchases',
} as const satisfies Partial<Record<NotificationCategory, string>>;

/**
 * Email purposes that are on until the person turns them off. Schedule
 * notices (bookings, changes, cancellations, invitations, reminders) are
 * transactional, so they follow the common practice of opt-out email. Other
 * categories, and marketing, stay off until turned on.
 */
export const defaultOnEmailPurposes: ReadonlySet<string> = new Set([
  notificationEmailPurposes.Schedule,
]);

/** Purpose of the separate marketing email choice used by campaigns. */
export const marketingEmailPurpose = 'marketing';

/** Categories that at least one registered notification type belongs to. */
export function producedNotificationCategories(): NotificationCategory[] {
  const used = new Set(
    Object.values(notificationTypes).map((definition) => definition.category),
  );
  return notificationCategories.filter((category) => used.has(category));
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function oneOf<const T extends readonly string[]>(
  value: unknown,
  allowed: T,
): T[number] | undefined {
  return typeof value === 'string' && allowed.includes(value)
    ? value
    : undefined;
}

/**
 * Reads a stored notification into a typed subject. Returns undefined for a
 * payload no registered producer writes, so callers show a neutral entry
 * rather than guessing a destination.
 */
export function classifyNotification(notification: {
  kind: string;
  payload: Record<string, unknown>;
}): NotificationSubject | undefined {
  const { kind, payload } = notification;
  const source = text(payload['source']);
  const event = text(payload['event']);
  if (kind === 'reminder' && source === 'conference_booking') {
    const bookingId = text(payload['bookingId']);
    return bookingId ? { type: 'conference_booking', bookingId } : undefined;
  }
  if (
    (kind === 'workflow' && event === 'calendar.event.changed') ||
    (kind === 'reminder' && source === 'calendar_reminder')
  ) {
    const context = oneOf(payload['context'], calendarContexts);
    const eventId = text(payload['eventId']);
    const startsAt = text(payload['startsAt']);
    const classId = text(payload['classId']);
    if (!context || !eventId || !startsAt) return undefined;
    if (context === 'class_session' && !classId) return undefined;
    const common = {
      context,
      eventId,
      ...(classId ? { classId } : {}),
      startsAt,
      family: payload['family'] === true,
    };
    if (kind === 'reminder') {
      // Reminders issued before lead times existed were one day ahead.
      const lead =
        payload['lead'] === undefined
          ? 'P1D'
          : oneOf(payload['lead'], calendarReminderLeads);
      return lead ? { type: 'calendar_reminder', lead, ...common } : undefined;
    }
    const change = oneOf(payload['change'], [
      'rescheduled',
      'cancelled',
      'invited',
    ] as const);
    return change ? { type: 'calendar_change', change, ...common } : undefined;
  }
  if (kind === 'workflow' && event === 'attendance.excuse.reviewed') {
    const requestId = text(payload['requestId']);
    const decision = oneOf(payload['decision'], [
      'approved',
      'denied',
    ] as const);
    return requestId && decision
      ? { type: 'attendance_excuse_reviewed', requestId, decision }
      : undefined;
  }
  if (kind === 'workflow' && event === 'attendance.notice.acknowledged') {
    const noticeId = text(payload['noticeId']);
    return noticeId
      ? { type: 'attendance_notice_acknowledged', noticeId }
      : undefined;
  }
  if (kind === 'workflow' && event === 'attendance.absence.recorded') {
    const attendanceId = text(payload['attendanceId']);
    const attendanceDate = text(payload['attendanceDate']);
    return attendanceId && attendanceDate
      ? { type: 'attendance_absence_recorded', attendanceId, attendanceDate }
      : undefined;
  }
  if (kind === 'workflow' && event === 'enrollment.changed') {
    const enrollmentId = text(payload['enrollmentId']);
    const classId = text(payload['classId']);
    const state = oneOf(payload['state'], enrollmentStates);
    return enrollmentId && state
      ? {
          type: 'enrollment_changed',
          enrollmentId,
          ...(classId ? { classId } : {}),
          state,
          family: payload['family'] === true,
        }
      : undefined;
  }
  if (kind === 'workflow' && event === 'purchase.fulfilled') {
    const orderId = text(payload['orderId']);
    return orderId ? { type: 'purchase_fulfilled', orderId } : undefined;
  }
  if (kind === 'workflow' && event === 'purchase.refunded') {
    const orderId = text(payload['orderId']);
    const refundId = text(payload['refundId']);
    return orderId && refundId
      ? { type: 'purchase_refunded', orderId, refundId }
      : undefined;
  }
  if (kind === 'message' && source === 'private_class_message') {
    const classId = text(payload['classId']);
    const threadId = text(payload['threadId']);
    const messageId = text(payload['messageId']);
    return classId && threadId && messageId
      ? { type: 'private_class_message', classId, threadId, messageId }
      : undefined;
  }
  if (kind === 'academic' && source === 'report_card') {
    const reportEvent = oneOf(event, ['published', 'corrected'] as const);
    return reportEvent
      ? {
          type: 'report_card',
          event: reportEvent,
          family: payload['family'] === true,
        }
      : undefined;
  }
  if (kind === 'academic' && source === 'learning_credential') {
    const credentialEvent = oneOf(event, [
      'issued',
      'reissued',
      'revoked',
    ] as const);
    return credentialEvent
      ? {
          type: 'learning_credential',
          event: credentialEvent,
          family: payload['family'] === true,
        }
      : undefined;
  }
  if (kind === 'academic' && source === 'grade') {
    const gradeEvent = oneOf(event, [
      'released',
      'corrected',
      'feedback',
      'missing',
    ] as const);
    const evaluationId = text(payload['evaluationId']);
    const classId = text(payload['classId']);
    return gradeEvent && evaluationId && classId
      ? {
          type: 'grade',
          event: gradeEvent,
          evaluationId,
          classId,
          hasFeedback: payload['hasFeedback'] === true,
          family: payload['family'] === true,
        }
      : undefined;
  }
  return undefined;
}

const enrollmentTitles: Record<EnrollmentNotificationState, string> = {
  active: 'Enrollment confirmed',
  withdrawn: 'Enrollment withdrawn',
  transferred: 'Enrollment transferred',
  completed: 'Enrollment completed',
  cancelled: 'Enrollment cancelled',
};

const calendarSubjectNames: Record<CalendarNotificationContext, string> = {
  appointment: 'Appointment',
  class_session: 'Class session',
  organization_event: 'Event',
};

/** A short, plain title for a classified notification. */
export function notificationTitle(subject: NotificationSubject): string {
  switch (subject.type) {
    case 'conference_booking':
      return 'Conference booked';
    case 'calendar_change':
      if (subject.change === 'invited') return 'Event invitation';
      return `${calendarSubjectNames[subject.context]} ${subject.change}`;
    case 'calendar_reminder':
      return `Upcoming ${calendarSubjectNames[subject.context].toLowerCase()}`;
    case 'attendance_excuse_reviewed':
      return subject.decision === 'approved'
        ? 'Absence excuse approved'
        : 'Absence excuse declined';
    case 'attendance_notice_acknowledged':
      return 'Absence notice acknowledged';
    case 'attendance_absence_recorded':
      return 'Absence recorded';
    case 'enrollment_changed':
      return enrollmentTitles[subject.state];
    case 'private_class_message':
      return 'New message';
    case 'purchase_fulfilled':
      return 'Purchase complete';
    case 'purchase_refunded':
      return 'Refund issued';
    case 'report_card':
      return subject.event === 'corrected'
        ? 'Report card corrected'
        : 'Report card published';
    case 'learning_credential':
      return subject.event === 'issued'
        ? 'Credential issued'
        : subject.event === 'reissued'
          ? 'Credential replaced'
          : 'Credential revoked';
    case 'grade':
      return subject.event === 'feedback'
        ? 'New feedback'
        : subject.event === 'missing'
          ? 'Missing work'
          : subject.event === 'corrected'
            ? 'Grade updated'
            : subject.hasFeedback
              ? 'Grade and feedback released'
              : 'Grade released';
  }
}

/**
 * Priority for a classified notification. Missing work asks for action even
 * though other grade events are routine.
 */
export function notificationPriority(
  subject: NotificationSubject,
): NotificationPriority {
  return subject.type === 'grade' && subject.event === 'missing'
    ? 'action-required'
    : notificationTypes[subject.type].priority;
}

/** Category for a classified notification, or a neutral fallback. */
export function notificationCategory(
  subject: NotificationSubject | undefined,
): NotificationCategory | undefined {
  return subject ? notificationTypes[subject.type].category : undefined;
}
