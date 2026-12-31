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

/** `overdue` goes to the people who can act, `unattended` to managers. */
export type WaitingStage = 'overdue' | 'unattended';
const waitingStages = ['overdue', 'unattended'] as const;

const sessionStaffChanges = [
  'room',
  'room_ended',
  'substitute',
  'replaced',
] as const;
export type SessionStaffChange = (typeof sessionStaffChanges)[number];

export type NotificationSubject =
  | { type: 'conference_booking'; bookingId: string }
  | {
      /** A class the organizer staffs overlaps a conference they have booked. */
      type: 'conference_class_clash';
      slotId: string;
      startsAt: string;
    }
  | {
      /** Who runs one class session, or one of its rooms, changed. */
      type: 'session_staff_change';
      change: SessionStaffChange;
      classSessionId: string;
      startsAt: string;
    }
  | {
      type: 'calendar_change';
      /** `scheduled` is sent for study group sessions, `invited` for events. */
      change: 'scheduled' | 'rescheduled' | 'cancelled' | 'invited';
      context: CalendarNotificationContext;
      eventId: string;
      classId?: string;
      startsAt: string;
      family: boolean;
      /** The event has Becomuna-hosted video. */
      online?: true;
      /** How many sessions changed together; `startsAt` is the first. */
      sessions?: number;
    }
  | {
      type: 'study_group_invited';
      classId: string;
      groupId: string;
      /** A guardian has to agree before the learner can join. */
      needsPermission: boolean;
    }
  | {
      /** Sent to the guardians of an invited child. */
      type: 'study_group_permission_requested';
      classId: string;
      groupId: string;
      learnerId: string;
    }
  | {
      type: 'study_group_permission_granted';
      classId: string;
      groupId: string;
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
      /** The event has Becomuna-hosted video. */
      online?: true;
    }
  | {
      type: 'assignment_due';
      assignmentId: string;
      classId: string;
      dueAt: string;
    }
  | {
      /** A class the learner is in begins within a week. */
      type: 'class_starting';
      classId: string;
      startsAt: string;
      family: boolean;
    }
  | {
      /** The registrar's request for information has had no answer for days. */
      type: 'application_waiting';
      applicationId: string;
      deploymentId: string;
      family: boolean;
    }
  | {
      /** An admission offer nobody has answered yet. */
      type: 'offer_ending';
      applicationId: string;
      deploymentId: string;
      offerId: string;
      endsAt: string;
      family: boolean;
    }
  | {
      type: 'work_reopened';
      assignmentId: string;
      classId: string;
      /** Work the learner sent came back; otherwise late work is accepted. */
      returned: boolean;
      submitBy: string;
    }
  | {
      type: 'site_compliance';
      stage: 'expiring' | 'expired';
      organizationId: string;
      siteId: string;
      documentId: string;
      title: string;
      expiresOn: string;
    }
  | {
      type: 'launch_approval';
      stage: 'ending' | 'ended' | 'withdrawn';
      organizationId: string;
      siteId: string;
      siteName: string;
      endsOn: string;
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
  | { type: 'attendance_letter_sent'; letterId: string }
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
  | { type: 'private_message'; threadId: string; messageId: string }
  | {
      type: 'safety_alert';
      operationId: string;
      reportId: string;
      /** Set while a learner waits: `unattended` tells a manager. */
      stage?: WaitingStage;
    }
  | { type: 'safety_alert_reply'; reportId: string }
  | { type: 'message_reported'; organizationId: string; reportId: string }
  | {
      type: 'class_announcement';
      classId: string;
      announcementId: string;
      family: boolean;
    }
  | {
      type: 'organization_announcement';
      organizationId: string;
      announcementId: string;
    }
  | { type: 'organization_alert'; organizationId: string; alertId: string }
  | {
      type: 'safeguarding_report';
      operationId: string;
      reportId: string;
      /** Set when nobody took the report up: `unattended` tells a manager. */
      stage?: WaitingStage;
    }
  | {
      /** Something staff must act on; it says nothing from the record. */
      type:
        | 'health_update_submitted'
        | 'support_referral_submitted'
        | 'custody_release_requested';
      itemId: string;
      operationId: string;
      stage?: WaitingStage;
    }
  | {
      type: 'health_update_reviewed';
      itemId: string;
      learnerId: string;
      state: 'accepted' | 'returned';
      family: boolean;
    }
  | { type: 'health_visit_recorded'; itemId: string; learnerId: string }
  | {
      type: 'support_referral_answered';
      itemId: string;
      state: 'accepted' | 'declined' | 'completed';
    }
  | {
      type: 'custody_release_decided';
      itemId: string;
      state: 'approved' | 'declined';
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
  | {
      type: 'admission_submitted';
      applicationId: string;
      deploymentId: string;
      operationId: string;
    }
  | {
      /** Someone asked about a program, or signed up for a public event. */
      type: 'prospect_asked';
      prospectId: string;
      operationId: string;
    }
  | {
      type: 'admission_decided';
      applicationId: string;
      deploymentId: string;
      decision: 'admit' | 'deny' | 'waitlist' | 'defer';
      family: boolean;
    }
  | {
      type: 'class_seat_offered';
      reservationId: string;
      classId: string;
      family: boolean;
    }
  | {
      type: 'admission_offer_responded';
      applicationId: string;
      offerId: string;
      operationId: string;
      state: 'accepted' | 'declined';
    }
  | {
      type: 'admission_offer_changed';
      applicationId: string;
      deploymentId: string;
      offerId: string;
      state: 'expired' | 'withdrawn';
      family: boolean;
    }
  | {
      type: 'admission_information_requested';
      applicationId: string;
      deploymentId: string;
      requestId: string;
      family: boolean;
    }
  | {
      type: 'requirement_changed';
      assignmentId: string;
      enrollmentId: string;
      requirementId: string;
      state:
        | 'satisfied'
        | 'waived'
        | 'cancelled'
        | 'expired'
        | 'recognized'
        | 'not_recognized'
        | 'recognition_ended';
      family: boolean;
    }
  | {
      /** A learner asked to count learning done elsewhere, for enrollment staff. */
      type: 'recognition_requested';
      recognitionId: string;
      operationId: string;
    }
  | {
      type: 'assessment_scorer_appointed';
      scoringAssignmentId: string;
      administrationId: string;
      classId: string;
    }
  | {
      type: 'assessment_access_granted';
      grantId: string;
      administrationId: string;
      classId: string;
    }
  | { type: 'purchase_fulfilled'; orderId: string }
  | { type: 'purchase_refunded'; orderId: string; refundId: string }
  | {
      type: 'account_new_sign_in';
      sessionId: string;
      method?: string;
      signedInAt: string;
    }
  | {
      type: 'account_signed_out_by_administrator';
      organizationId: string;
      revokedCount: number;
    }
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
  'study_group',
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

/**
 * Message classes from the notification channel standard
 * (docs/engineering/NOTIFICATION-CHANNEL-STANDARD.md). Every notification type
 * has exactly one; the class, not the producer, decides channels and defaults.
 * Marketing is not a notification class: campaigns have their own consent.
 */
export const notificationClasses = [
  'security',
  'emergency',
  'transactional',
  'action_required',
  'activity',
] as const;
export type NotificationClass = (typeof notificationClasses)[number];

/**
 * How a channel treats a class. `always`: sent and cannot be turned off.
 * `default_on`: sent unless the person turns it off. `opt_in`: sent only when
 * the person turns it on. `never`: the channel does not carry the class.
 */
export type ChannelRule = 'always' | 'default_on' | 'opt_in' | 'never';

export interface ChannelPolicy {
  inApp: 'always';
  email: ChannelRule;
  /** Web push to a person's subscribed browsers (`0141-notification-web-push`). */
  push: ChannelRule;
  /** Whether quiet hours delay push and email for the class. */
  quietHours: 'respect' | 'override';
  /** Whether an email still goes out once the person has read it in the app. */
  afterReadInApp: 'send' | 'skip';
  /** Minutes an email waits so that reading it in the app can skip it. */
  emailGraceMinutes: number;
}

export const notificationChannelPolicy: Readonly<
  Record<NotificationClass, ChannelPolicy>
> = {
  security: {
    inApp: 'always',
    email: 'always',
    push: 'always',
    quietHours: 'override',
    afterReadInApp: 'send',
    emailGraceMinutes: 0,
  },
  emergency: {
    inApp: 'always',
    email: 'always',
    push: 'always',
    quietHours: 'override',
    afterReadInApp: 'send',
    emailGraceMinutes: 0,
  },
  transactional: {
    inApp: 'always',
    email: 'always',
    push: 'never',
    quietHours: 'respect',
    afterReadInApp: 'send',
    emailGraceMinutes: 0,
  },
  action_required: {
    inApp: 'always',
    email: 'default_on',
    push: 'default_on',
    quietHours: 'respect',
    afterReadInApp: 'skip',
    emailGraceMinutes: 0,
  },
  activity: {
    inApp: 'always',
    email: 'opt_in',
    push: 'default_on',
    quietHours: 'respect',
    afterReadInApp: 'skip',
    emailGraceMinutes: 10,
  },
};

/** Campaign email: explicit consent, never in the feed and never pushed. */
export const marketingChannelPolicy = {
  inApp: 'never',
  email: 'opt_in',
  push: 'never',
} as const satisfies Record<'inApp' | 'email' | 'push', ChannelRule>;

export interface NotificationTypeDefinition {
  kind: NotificationKind;
  /** The payload `source` or `event` value the producer writes. */
  producerKey: { field: 'source' | 'event'; value: string };
  category: NotificationCategory;
  /** The type's usual class; {@link notificationClass} applies event overrides. */
  messageClass: NotificationClass;
}

export const notificationTypes: Readonly<
  Record<NotificationType, NotificationTypeDefinition>
> = {
  conference_booking: {
    kind: 'reminder',
    producerKey: { field: 'source', value: 'conference_booking' },
    category: 'Schedule',
    messageClass: 'transactional',
  },
  conference_class_clash: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'conference.class.clash' },
    category: 'Schedule',
    messageClass: 'action_required',
  },
  session_staff_change: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'session.staff.changed' },
    category: 'Schedule',
    messageClass: 'action_required',
  },
  calendar_change: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'calendar.event.changed' },
    category: 'Schedule',
    messageClass: 'action_required',
  },
  study_group_invited: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'study_group.invited' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  study_group_permission_requested: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'study_group.permission.requested' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  study_group_permission_granted: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'study_group.permission.granted' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  calendar_reminder: {
    kind: 'reminder',
    producerKey: { field: 'source', value: 'calendar_reminder' },
    category: 'Schedule',
    messageClass: 'action_required',
  },
  assignment_due: {
    kind: 'reminder',
    producerKey: { field: 'source', value: 'assignment_due' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  class_starting: {
    kind: 'reminder',
    producerKey: { field: 'source', value: 'class_starting' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  application_waiting: {
    kind: 'reminder',
    producerKey: { field: 'source', value: 'application_waiting' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  offer_ending: {
    kind: 'reminder',
    producerKey: { field: 'source', value: 'offer_ending' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  work_reopened: {
    kind: 'academic',
    producerKey: { field: 'source', value: 'work_reopened' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  site_compliance: {
    kind: 'reminder',
    producerKey: { field: 'source', value: 'site_compliance' },
    category: 'Schedule',
    messageClass: 'action_required',
  },
  launch_approval: {
    kind: 'reminder',
    producerKey: { field: 'source', value: 'launch_approval' },
    category: 'Schedule',
    messageClass: 'action_required',
  },
  attendance_excuse_reviewed: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'attendance.excuse.reviewed' },
    category: 'Learning',
    messageClass: 'transactional',
  },
  attendance_notice_acknowledged: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'attendance.notice.acknowledged' },
    category: 'Learning',
    messageClass: 'transactional',
  },
  attendance_absence_recorded: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'attendance.absence.recorded' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  attendance_letter_sent: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'attendance.letter.sent' },
    category: 'Learning',
    messageClass: 'transactional',
  },
  enrollment_changed: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'enrollment.changed' },
    category: 'Learning',
    messageClass: 'transactional',
  },
  private_class_message: {
    kind: 'message',
    producerKey: { field: 'source', value: 'private_class_message' },
    category: 'Communications',
    messageClass: 'activity',
  },
  private_message: {
    kind: 'message',
    producerKey: { field: 'source', value: 'private_message' },
    category: 'Communications',
    messageClass: 'activity',
  },
  safety_alert: {
    kind: 'safety',
    producerKey: { field: 'source', value: 'safety_alert' },
    category: 'Communications',
    messageClass: 'emergency',
  },
  safety_alert_reply: {
    kind: 'message',
    producerKey: { field: 'source', value: 'safety_alert_reply' },
    category: 'Communications',
    messageClass: 'activity',
  },
  message_reported: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'message.reported' },
    category: 'Communications',
    messageClass: 'action_required',
  },
  class_announcement: {
    kind: 'announcement',
    producerKey: { field: 'source', value: 'class_announcement' },
    category: 'Communications',
    messageClass: 'activity',
  },
  organization_announcement: {
    kind: 'announcement',
    producerKey: { field: 'source', value: 'organization_announcement' },
    category: 'Communications',
    messageClass: 'activity',
  },
  organization_alert: {
    kind: 'safety',
    producerKey: { field: 'source', value: 'organization_alert' },
    category: 'Community',
    messageClass: 'emergency',
  },
  health_update_submitted: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'health.update.submitted' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  health_update_reviewed: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'health.update.reviewed' },
    category: 'Learning',
    messageClass: 'transactional',
  },
  health_visit_recorded: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'health.visit.recorded' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  support_referral_submitted: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'support.referral.submitted' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  support_referral_answered: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'support.referral.answered' },
    category: 'Learning',
    messageClass: 'transactional',
  },
  custody_release_requested: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'custody.release.requested' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  custody_release_decided: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'custody.release.decided' },
    category: 'Learning',
    messageClass: 'transactional',
  },
  safeguarding_report: {
    kind: 'safety',
    producerKey: { field: 'source', value: 'safeguarding_report' },
    category: 'Operations',
    messageClass: 'emergency',
  },
  report_card: {
    kind: 'academic',
    producerKey: { field: 'source', value: 'report_card' },
    category: 'Learning',
    messageClass: 'transactional',
  },
  learning_credential: {
    kind: 'academic',
    producerKey: { field: 'source', value: 'learning_credential' },
    category: 'Learning',
    messageClass: 'transactional',
  },
  grade: {
    kind: 'academic',
    producerKey: { field: 'source', value: 'grade' },
    category: 'Learning',
    messageClass: 'activity',
  },
  admission_submitted: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'admission.application.submitted' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  prospect_asked: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'prospect.inquiry.received' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  admission_decided: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'admission.decided' },
    category: 'Learning',
    messageClass: 'transactional',
  },
  class_seat_offered: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'class.seat.offered' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  admission_offer_responded: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'admission.offer.responded' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  admission_offer_changed: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'admission.offer.changed' },
    category: 'Learning',
    messageClass: 'transactional',
  },
  admission_information_requested: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'admission.information.requested' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  requirement_changed: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'requirement.changed' },
    category: 'Learning',
    messageClass: 'transactional',
  },
  recognition_requested: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'requirement.recognition.requested' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  assessment_scorer_appointed: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'assessment.scorer.appointed' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  assessment_access_granted: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'assessment.access.granted' },
    category: 'Learning',
    messageClass: 'action_required',
  },
  purchase_fulfilled: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'purchase.fulfilled' },
    category: 'Commercial',
    messageClass: 'transactional',
  },
  purchase_refunded: {
    kind: 'workflow',
    producerKey: { field: 'event', value: 'purchase.refunded' },
    category: 'Commercial',
    messageClass: 'transactional',
  },
  account_new_sign_in: {
    kind: 'other',
    producerKey: { field: 'event', value: 'account.sign_in.new_device' },
    category: 'Account & security',
    messageClass: 'security',
  },
  account_signed_out_by_administrator: {
    kind: 'other',
    producerKey: {
      field: 'event',
      value: 'account.sessions.revoked_by_administrator',
    },
    category: 'Account & security',
    messageClass: 'security',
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

/** Purpose of the separate marketing email choice used by campaigns. */
export const marketingEmailPurpose = 'marketing';

/**
 * Purpose of the choice that lets email or push show the start of a message
 * or announcement. Off on each channel until the person turns it on.
 */
export const alertPreviewPurpose = 'previews';

/**
 * Purpose of the one email choice for action-required notifications. It is on
 * unless the person turns it off; activity email stays per category and off
 * until turned on.
 */
export const alertEmailPurpose = 'alerts';

export interface NotificationPreferenceGroup {
  id: string;
  messageClass: NotificationClass;
  /** The email choice purpose, absent when email cannot be turned off. */
  emailPurpose?: string;
  /** Categories whose types this group covers. */
  categories: NotificationCategory[];
}

/**
 * The rows of the preference screen, in order: one row per class that has
 * produced types, except activity, which has one row per category so a person
 * can take grade email without message email.
 */
export function notificationPreferenceGroups(): NotificationPreferenceGroup[] {
  const subjects = Object.entries(notificationTypes) as [
    NotificationType,
    NotificationTypeDefinition,
  ][];
  // Missing work is the one event-level override; it adds Learning to alerts.
  const classOf = (
    type: NotificationType,
    definition: NotificationTypeDefinition,
  ) =>
    type === 'grade'
      ? (['activity', 'action_required'] as const)
      : [definition.messageClass];
  const categoriesFor = (messageClass: NotificationClass) =>
    notificationCategories.filter((category) =>
      subjects.some(
        ([type, definition]) =>
          definition.category === category &&
          classOf(type, definition).includes(messageClass as never),
      ),
    );
  const groups: NotificationPreferenceGroup[] = [];
  for (const messageClass of ['security', 'emergency'] as const) {
    const categories = categoriesFor(messageClass);
    if (categories.length)
      groups.push({ id: messageClass, messageClass, categories });
  }
  const alerts = categoriesFor('action_required');
  if (alerts.length)
    groups.push({
      id: 'action_required',
      messageClass: 'action_required',
      emailPurpose: alertEmailPurpose,
      categories: alerts,
    });
  for (const category of categoriesFor('activity')) {
    const emailPurpose = (
      notificationEmailPurposes as Partial<Record<NotificationCategory, string>>
    )[category];
    if (emailPurpose)
      groups.push({
        id: `activity:${category}`,
        messageClass: 'activity',
        emailPurpose,
        categories: [category],
      });
  }
  const records = categoriesFor('transactional');
  if (records.length)
    groups.push({
      id: 'transactional',
      messageClass: 'transactional',
      categories: records,
    });
  return groups;
}

/** Categories that at least one registered notification type belongs to. */
export function producedNotificationCategories(): NotificationCategory[] {
  const used = new Set(
    Object.values(notificationTypes).map((definition) => definition.category),
  );
  return notificationCategories.filter((category) => used.has(category));
}

const careRequestTypes = {
  'health.update.submitted': 'health_update_submitted',
  'support.referral.submitted': 'support_referral_submitted',
  'custody.release.requested': 'custody_release_requested',
} as const;

const careRequestTitles: Record<
  (typeof careRequestTypes)[keyof typeof careRequestTypes],
  Record<WaitingStage | 'new', string>
> = {
  health_update_submitted: {
    new: 'Health update to review',
    overdue: 'Health update still waiting',
    unattended: 'Health update not reviewed',
  },
  support_referral_submitted: {
    new: 'New support referral',
    overdue: 'Support referral still waiting',
    unattended: 'Support referral not taken up',
  },
  custody_release_requested: {
    new: 'Custody hold request to review',
    overdue: 'Custody hold request still waiting',
    unattended: 'Custody hold request not reviewed',
  },
};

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
  if (kind === 'reminder' && source === 'assignment_due') {
    const assignmentId = text(payload['assignmentId']);
    const classId = text(payload['classId']);
    const dueAt = text(payload['dueAt']);
    return assignmentId && classId && dueAt
      ? { type: 'assignment_due', assignmentId, classId, dueAt }
      : undefined;
  }
  if (kind === 'reminder' && source === 'class_starting') {
    const classId = text(payload['classId']);
    const startsAt = text(payload['startsAt']);
    return classId && startsAt
      ? {
          type: 'class_starting',
          classId,
          startsAt,
          family: payload['family'] === true,
        }
      : undefined;
  }
  if (
    kind === 'reminder' &&
    (source === 'application_waiting' || source === 'offer_ending')
  ) {
    const applicationId = text(payload['applicationId']);
    const deploymentId = text(payload['deploymentId']);
    if (!applicationId || !deploymentId) return undefined;
    const family = payload['family'] === true;
    if (source === 'application_waiting')
      return { type: source, applicationId, deploymentId, family };
    const offerId = text(payload['offerId']);
    const endsAt = text(payload['endsAt']);
    return offerId && endsAt
      ? { type: source, applicationId, deploymentId, offerId, endsAt, family }
      : undefined;
  }
  if (kind === 'academic' && source === 'work_reopened') {
    const assignmentId = text(payload['assignmentId']);
    const classId = text(payload['classId']);
    const submitBy = text(payload['submitBy']);
    return assignmentId && classId && submitBy
      ? {
          type: 'work_reopened',
          assignmentId,
          classId,
          returned: payload['returned'] === true,
          submitBy,
        }
      : undefined;
  }
  if (kind === 'reminder' && source === 'site_compliance') {
    const stage = payload['stage'];
    const organizationId = text(payload['organizationId']);
    const siteId = text(payload['siteId']);
    const documentId = text(payload['documentId']);
    const title = text(payload['title']);
    const expiresOn = text(payload['expiresOn']);
    return (stage === 'expiring' || stage === 'expired') &&
      organizationId &&
      siteId &&
      documentId &&
      title &&
      expiresOn
      ? {
          type: 'site_compliance',
          stage,
          organizationId,
          siteId,
          documentId,
          title,
          expiresOn,
        }
      : undefined;
  }
  if (kind === 'reminder' && source === 'launch_approval') {
    const stage = payload['stage'];
    const organizationId = text(payload['organizationId']);
    const siteId = text(payload['siteId']);
    const siteName = text(payload['siteName']);
    const endsOn = text(payload['endsOn']);
    return (stage === 'ending' || stage === 'ended' || stage === 'withdrawn') &&
      organizationId &&
      siteId &&
      siteName &&
      endsOn
      ? {
          type: 'launch_approval',
          stage,
          organizationId,
          siteId,
          siteName,
          endsOn,
        }
      : undefined;
  }
  if (kind === 'reminder' && source === 'conference_booking') {
    const bookingId = text(payload['bookingId']);
    return bookingId ? { type: 'conference_booking', bookingId } : undefined;
  }
  if (kind === 'workflow' && event === 'conference.class.clash') {
    const slotId = text(payload['slotId']);
    const startsAt = text(payload['startsAt']);
    return slotId && startsAt
      ? { type: 'conference_class_clash', slotId, startsAt }
      : undefined;
  }
  if (kind === 'workflow' && event === 'session.staff.changed') {
    const change = oneOf(payload['change'], sessionStaffChanges);
    const classSessionId = text(payload['classSessionId']);
    const startsAt = text(payload['startsAt']);
    return change && classSessionId && startsAt
      ? { type: 'session_staff_change', change, classSessionId, startsAt }
      : undefined;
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
    if (
      (context === 'class_session' || context === 'study_group') &&
      !classId
    ) {
      return undefined;
    }
    const common = {
      context,
      eventId,
      ...(classId ? { classId } : {}),
      startsAt,
      family: payload['family'] === true,
      ...(payload['online'] === true ? { online: true as const } : {}),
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
      'scheduled',
      'rescheduled',
      'cancelled',
      'invited',
    ] as const);
    const sessions = payload['sessions'];
    return change
      ? {
          type: 'calendar_change',
          change,
          ...common,
          ...(typeof sessions === 'number' &&
          Number.isInteger(sessions) &&
          sessions > 1
            ? { sessions }
            : {}),
        }
      : undefined;
  }
  if (kind === 'workflow' && event?.startsWith('study_group.')) {
    const classId = text(payload['classId']);
    const groupId = text(payload['groupId']);
    if (!classId || !groupId) return undefined;
    if (event === 'study_group.invited') {
      return {
        type: 'study_group_invited',
        classId,
        groupId,
        needsPermission: payload['needsPermission'] === true,
      };
    }
    if (event === 'study_group.permission.requested') {
      const learnerId = text(payload['learnerId']);
      return learnerId
        ? {
            type: 'study_group_permission_requested',
            classId,
            groupId,
            learnerId,
          }
        : undefined;
    }
    return event === 'study_group.permission.granted'
      ? { type: 'study_group_permission_granted', classId, groupId }
      : undefined;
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
  if (kind === 'workflow' && event === 'attendance.letter.sent') {
    const letterId = text(payload['letterId']);
    return letterId ? { type: 'attendance_letter_sent', letterId } : undefined;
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
  if (kind === 'workflow' && event === 'admission.application.submitted') {
    const applicationId = text(payload['applicationId']);
    const deploymentId = text(payload['deploymentId']);
    const operationId = text(payload['operationId']);
    return applicationId && deploymentId && operationId
      ? {
          type: 'admission_submitted',
          applicationId,
          deploymentId,
          operationId,
        }
      : undefined;
  }
  if (kind === 'workflow' && event === 'prospect.inquiry.received') {
    const prospectId = text(payload['prospectId']);
    const operationId = text(payload['operationId']);
    return prospectId && operationId
      ? { type: 'prospect_asked', prospectId, operationId }
      : undefined;
  }
  if (kind === 'workflow' && event === 'admission.decided') {
    const applicationId = text(payload['applicationId']);
    const deploymentId = text(payload['deploymentId']);
    const decision = oneOf(payload['decision'], [
      'admit',
      'deny',
      'waitlist',
      'defer',
    ] as const);
    return applicationId && deploymentId && decision
      ? {
          type: 'admission_decided',
          applicationId,
          deploymentId,
          decision,
          family: payload['family'] === true,
        }
      : undefined;
  }
  if (kind === 'workflow' && event === 'class.seat.offered') {
    const reservationId = text(payload['reservationId']);
    const classId = text(payload['classId']);
    return reservationId && classId
      ? {
          type: 'class_seat_offered',
          reservationId,
          classId,
          family: payload['family'] === true,
        }
      : undefined;
  }
  if (kind === 'workflow' && event === 'admission.offer.responded') {
    const applicationId = text(payload['applicationId']);
    const offerId = text(payload['offerId']);
    const operationId = text(payload['operationId']);
    const state = oneOf(payload['state'], ['accepted', 'declined'] as const);
    return applicationId && offerId && operationId && state
      ? {
          type: 'admission_offer_responded',
          applicationId,
          offerId,
          operationId,
          state,
        }
      : undefined;
  }
  if (kind === 'workflow' && event === 'admission.offer.changed') {
    const applicationId = text(payload['applicationId']);
    const deploymentId = text(payload['deploymentId']);
    const offerId = text(payload['offerId']);
    const state = oneOf(payload['state'], ['expired', 'withdrawn'] as const);
    return applicationId && deploymentId && offerId && state
      ? {
          type: 'admission_offer_changed',
          applicationId,
          deploymentId,
          offerId,
          state,
          family: payload['family'] === true,
        }
      : undefined;
  }
  if (kind === 'workflow' && event === 'admission.information.requested') {
    const applicationId = text(payload['applicationId']);
    const deploymentId = text(payload['deploymentId']);
    const requestId = text(payload['requestId']);
    return applicationId && deploymentId && requestId
      ? {
          type: 'admission_information_requested',
          applicationId,
          deploymentId,
          requestId,
          family: payload['family'] === true,
        }
      : undefined;
  }
  if (kind === 'workflow' && event === 'requirement.recognition.requested') {
    const recognitionId = text(payload['recognitionId']);
    const operationId = text(payload['operationId']);
    return recognitionId && operationId
      ? { type: 'recognition_requested', recognitionId, operationId }
      : undefined;
  }
  if (kind === 'workflow' && event === 'requirement.changed') {
    const assignmentId = text(payload['assignmentId']);
    const enrollmentId = text(payload['enrollmentId']);
    const requirementId = text(payload['requirementId']);
    const state = oneOf(payload['state'], [
      'satisfied',
      'waived',
      'cancelled',
      'expired',
      'recognized',
      'not_recognized',
      'recognition_ended',
    ] as const);
    return assignmentId && enrollmentId && requirementId && state
      ? {
          type: 'requirement_changed',
          assignmentId,
          enrollmentId,
          requirementId,
          state,
          family: payload['family'] === true,
        }
      : undefined;
  }
  if (kind === 'workflow' && event === 'assessment.scorer.appointed') {
    const scoringAssignmentId = text(payload['scoringAssignmentId']);
    const administrationId = text(payload['administrationId']);
    const classId = text(payload['classId']);
    return scoringAssignmentId && administrationId && classId
      ? {
          type: 'assessment_scorer_appointed',
          scoringAssignmentId,
          administrationId,
          classId,
        }
      : undefined;
  }
  if (kind === 'workflow' && event === 'assessment.access.granted') {
    const grantId = text(payload['grantId']);
    const administrationId = text(payload['administrationId']);
    const classId = text(payload['classId']);
    return grantId && administrationId && classId
      ? {
          type: 'assessment_access_granted',
          grantId,
          administrationId,
          classId,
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
  if (kind === 'other' && event === 'account.sign_in.new_device') {
    const sessionId = text(payload['sessionId']);
    const signedInAt = text(payload['signedInAt']);
    const method = text(payload['method']);
    return sessionId && signedInAt
      ? {
          type: 'account_new_sign_in',
          sessionId,
          ...(method ? { method } : {}),
          signedInAt,
        }
      : undefined;
  }
  if (
    kind === 'other' &&
    event === 'account.sessions.revoked_by_administrator'
  ) {
    const organizationId = text(payload['organizationId']);
    const revokedCount = payload['revokedCount'];
    return organizationId && typeof revokedCount === 'number'
      ? {
          type: 'account_signed_out_by_administrator',
          organizationId,
          revokedCount,
        }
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
  if (kind === 'message' && source === 'private_message') {
    const threadId = text(payload['threadId']);
    const messageId = text(payload['messageId']);
    return threadId && messageId
      ? { type: 'private_message', threadId, messageId }
      : undefined;
  }
  if (kind === 'safety' && source === 'safety_alert') {
    const operationId = text(payload['operationId']);
    const reportId = text(payload['reportId']);
    const stage = oneOf(payload['stage'], waitingStages);
    if (payload['stage'] !== undefined && !stage) return undefined;
    return operationId && reportId
      ? {
          type: 'safety_alert',
          operationId,
          reportId,
          ...(stage ? { stage } : {}),
        }
      : undefined;
  }
  if (kind === 'workflow' && event && event in careRequestTypes) {
    const itemId = text(payload['itemId']);
    const operationId = text(payload['operationId']);
    const stage = oneOf(payload['stage'], waitingStages);
    if (payload['stage'] !== undefined && !stage) return undefined;
    return itemId && operationId
      ? {
          type: careRequestTypes[event as keyof typeof careRequestTypes],
          itemId,
          operationId,
          ...(stage ? { stage } : {}),
        }
      : undefined;
  }
  if (kind === 'workflow' && event === 'health.update.reviewed') {
    const itemId = text(payload['itemId']);
    const learnerId = text(payload['learnerId']);
    const state = oneOf(payload['state'], ['accepted', 'returned'] as const);
    return itemId && learnerId && state
      ? {
          type: 'health_update_reviewed',
          itemId,
          learnerId,
          state,
          family: payload['family'] === true,
        }
      : undefined;
  }
  if (kind === 'workflow' && event === 'health.visit.recorded') {
    const itemId = text(payload['itemId']);
    const learnerId = text(payload['learnerId']);
    return itemId && learnerId
      ? { type: 'health_visit_recorded', itemId, learnerId }
      : undefined;
  }
  if (kind === 'workflow' && event === 'support.referral.answered') {
    const itemId = text(payload['itemId']);
    const state = oneOf(payload['state'], [
      'accepted',
      'declined',
      'completed',
    ] as const);
    return itemId && state
      ? { type: 'support_referral_answered', itemId, state }
      : undefined;
  }
  if (kind === 'workflow' && event === 'custody.release.decided') {
    const itemId = text(payload['itemId']);
    const state = oneOf(payload['state'], ['approved', 'declined'] as const);
    return itemId && state
      ? { type: 'custody_release_decided', itemId, state }
      : undefined;
  }
  if (kind === 'message' && source === 'safety_alert_reply') {
    const reportId = text(payload['reportId']);
    return reportId ? { type: 'safety_alert_reply', reportId } : undefined;
  }
  if (kind === 'workflow' && event === 'message.reported') {
    const organizationId = text(payload['organizationId']);
    const reportId = text(payload['reportId']);
    return organizationId && reportId
      ? { type: 'message_reported', organizationId, reportId }
      : undefined;
  }
  if (kind === 'announcement' && source === 'class_announcement') {
    const classId = text(payload['classId']);
    const announcementId = text(payload['announcementId']);
    return classId && announcementId
      ? {
          type: 'class_announcement',
          classId,
          announcementId,
          family: payload['family'] === true,
        }
      : undefined;
  }
  if (kind === 'announcement' && source === 'organization_announcement') {
    const organizationId = text(payload['organizationId']);
    const announcementId = text(payload['announcementId']);
    return organizationId && announcementId
      ? { type: 'organization_announcement', organizationId, announcementId }
      : undefined;
  }
  if (kind === 'safety' && source === 'organization_alert') {
    const organizationId = text(payload['organizationId']);
    const alertId = text(payload['alertId']);
    return organizationId && alertId
      ? { type: 'organization_alert', organizationId, alertId }
      : undefined;
  }
  if (kind === 'safety' && source === 'safeguarding_report') {
    const operationId = text(payload['operationId']);
    const reportId = text(payload['reportId']);
    const stage = oneOf(payload['stage'], waitingStages);
    if (payload['stage'] !== undefined && !stage) return undefined;
    return operationId && reportId
      ? {
          type: 'safeguarding_report',
          operationId,
          reportId,
          ...(stage ? { stage } : {}),
        }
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
  study_group: 'Study group session',
  organization_event: 'Event',
};

const requirementTitles = {
  satisfied: 'Program requirement met',
  waived: 'Program requirement waived',
  cancelled: 'Program requirement removed',
  expired: 'Program requirement expired',
  recognized: 'Earlier learning recognized',
  not_recognized: 'Earlier learning not recognized',
  recognition_ended: 'Recognition of earlier learning ended',
} as const;

const sessionStaffTitles: Record<SessionStaffChange, string> = {
  room: 'You are running a room for a class',
  room_ended: 'You no longer run a room for a class',
  substitute: 'You are teaching a class session',
  replaced: 'Someone else is teaching your class session',
};

/** A short, plain title for a classified notification. */
export function notificationTitle(subject: NotificationSubject): string {
  switch (subject.type) {
    case 'conference_booking':
      return 'Conference booked';
    case 'conference_class_clash':
      return 'Class clashes with your conference';
    case 'session_staff_change':
      return sessionStaffTitles[subject.change];
    case 'study_group_invited':
      return 'Study group invitation';
    case 'study_group_permission_requested':
      return 'Your permission is needed for a study group';
    case 'study_group_permission_granted':
      return 'You can take part in a study group';
    case 'calendar_change':
      if (subject.change === 'invited') return 'Event invitation';
      return `${calendarSubjectNames[subject.context]} ${subject.change}`;
    case 'calendar_reminder':
      return `Upcoming ${calendarSubjectNames[subject.context].toLowerCase()}`;
    case 'assignment_due':
      return 'Assignment due tomorrow';
    case 'class_starting':
      return 'Your class starts soon';
    case 'application_waiting':
      return 'Your application still needs information';
    case 'offer_ending':
      return 'Your offer ends soon';
    case 'work_reopened':
      return 'Your teacher reopened an assignment';
    case 'launch_approval':
      return subject.stage === 'ending'
        ? 'Launch approval ending soon'
        : subject.stage === 'ended'
          ? 'Launch approval ended'
          : 'Launch approval withdrawn';
    case 'site_compliance':
      return subject.stage === 'expired'
        ? 'Site document expired'
        : 'Site document expiring soon';
    case 'attendance_excuse_reviewed':
      return subject.decision === 'approved'
        ? 'Absence excuse approved'
        : 'Absence excuse declined';
    case 'attendance_notice_acknowledged':
      return 'Absence notice acknowledged';
    case 'attendance_absence_recorded':
      return 'Absence recorded';
    case 'attendance_letter_sent':
      return 'Attendance letter';
    case 'enrollment_changed':
      return enrollmentTitles[subject.state];
    case 'private_class_message':
    case 'private_message':
    case 'safety_alert_reply':
      return 'New message';
    case 'safety_alert':
      return subject.stage === 'overdue'
        ? 'Safety alert still waiting'
        : subject.stage === 'unattended'
          ? 'Safety alert not answered'
          : 'Safety alert needs attention';
    case 'health_update_submitted':
    case 'support_referral_submitted':
    case 'custody_release_requested':
      return careRequestTitles[subject.type][subject.stage ?? 'new'];
    case 'health_update_reviewed':
      return subject.state === 'accepted'
        ? 'Health update accepted'
        : 'Health update returned';
    case 'health_visit_recorded':
      return 'Health visit recorded';
    case 'support_referral_answered':
      return subject.state === 'accepted'
        ? 'Support referral accepted'
        : subject.state === 'declined'
          ? 'Support referral declined'
          : 'Support referral completed';
    case 'custody_release_decided':
      return subject.state === 'approved'
        ? 'Custody hold lifted'
        : 'Custody hold kept';
    case 'message_reported':
      return 'Message reported';
    case 'class_announcement':
      return 'New class announcement';
    case 'organization_announcement':
      return 'New announcement';
    case 'organization_alert':
      return 'Urgent notice';
    case 'safeguarding_report':
      return subject.stage === 'overdue'
        ? 'Safety report still waiting'
        : subject.stage === 'unattended'
          ? 'Safety report not taken up'
          : 'New safety report to review';
    case 'admission_submitted':
      return 'New application to review';
    case 'prospect_asked':
      return 'New question or interest in a program';
    case 'admission_decided':
      return 'Admission decision';
    case 'class_seat_offered':
      return 'A class seat is being held';
    case 'admission_offer_responded':
      return subject.state === 'accepted'
        ? 'Admission offer accepted'
        : 'Admission offer declined';
    case 'admission_offer_changed':
      return subject.state === 'expired'
        ? 'Admission offer expired'
        : 'Admission offer withdrawn';
    case 'admission_information_requested':
      return 'More information needed for an application';
    case 'requirement_changed':
      return requirementTitles[subject.state];
    case 'recognition_requested':
      return 'Earlier learning to look at';
    case 'assessment_scorer_appointed':
      return 'You were asked to score an assessment';
    case 'assessment_access_granted':
      return 'An assessment is open to you';
    case 'purchase_fulfilled':
      return 'Purchase complete';
    case 'purchase_refunded':
      return 'Refund issued';
    case 'account_new_sign_in':
      return 'New sign-in to your account';
    case 'account_signed_out_by_administrator':
      return 'Signed out by an administrator';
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
 * Class of a classified notification. Missing work asks for action even
 * though other grade events are activity. The database function
 * `becomuna_auth.notification_class` must agree; the SDK test checks it.
 */
export function notificationClass(
  subject: NotificationSubject,
): NotificationClass {
  return subject.type === 'grade' && subject.event === 'missing'
    ? 'action_required'
    : notificationTypes[subject.type].messageClass;
}

/** Feed priority: everything that is not routine activity or a record. */
export function notificationPriority(
  subject: NotificationSubject,
): NotificationPriority {
  const messageClass = notificationClass(subject);
  return messageClass === 'transactional' || messageClass === 'activity'
    ? 'routine'
    : 'action-required';
}

/** Category for a classified notification, or a neutral fallback. */
export function notificationCategory(
  subject: NotificationSubject | undefined,
): NotificationCategory | undefined {
  return subject ? notificationTypes[subject.type].category : undefined;
}
