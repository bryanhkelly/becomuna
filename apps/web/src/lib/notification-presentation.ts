import {
  classifyNotification,
  notificationCategory,
  notificationTitle,
  notificationPriority,
  type NotificationSubject,
  type paths,
} from '@becomuna/sdk';
import type { NotificationItem } from '@becomuna/brentwood';
import { learnerAssessmentPath, scoringPath } from './assessment-governance.js';
import { custodyHoldsPath } from './child-release.js';
import { enrollmentQueuePath } from './enrollment-queues.js';
import { familyPath } from './family.js';
import { recordPath } from './record-routes.js';

export type StoredNotification =
  paths['/api/v1/me/notifications']['get']['responses'][200]['content']['application/json']['items'][number];

/** Names the API could read for this person; any of them may be missing. */
type NotificationContext = NonNullable<StoredNotification['context']>;

export interface NotificationAudience {
  /** The workspace holds a guardian relationship, so family routes apply. */
  family: boolean;
}

/** Application route for a classified notification; the route itself enforces access. */
export function notificationDestination(
  subject: NotificationSubject,
  audience: NotificationAudience,
): string {
  switch (subject.type) {
    case 'conference_booking':
    case 'conference_class_clash':
      return '/conferences';
    case 'assignment_due':
      return '/learning/assignments';
    case 'work_reopened':
      return `/learning/classes/${encodeURIComponent(subject.classId)}?view=assignments&assignment=${encodeURIComponent(subject.assignmentId)}`;
    case 'site_compliance':
      return `/organizations/${encodeURIComponent(subject.organizationId)}/sites/${encodeURIComponent(subject.siteId)}/settings/documents`;
    case 'launch_approval':
      return `/organizations/${encodeURIComponent(subject.organizationId)}/sites/${encodeURIComponent(subject.siteId)}/settings/approval`;
    case 'study_group_invited':
    case 'study_group_permission_granted':
      return `/learning/classes/${encodeURIComponent(subject.classId)}?view=study-groups`;
    case 'study_group_permission_requested':
      return `/family/classes/${encodeURIComponent(subject.classId)}/study-groups?${new URLSearchParams({ learnerId: subject.learnerId }).toString()}`;
    case 'calendar_change':
    case 'calendar_reminder':
      if (
        subject.context === 'appointment' ||
        subject.context === 'organization_event'
      ) {
        return recordPath({ kind: 'personal-event', eventId: subject.eventId });
      }
      if (subject.family) return '/family';
      return subject.classId
        ? `/learning/classes/${encodeURIComponent(subject.classId)}?view=${subject.context === 'study_group' ? 'study-groups' : 'schedule'}`
        : '/learning';
    case 'attendance_excuse_reviewed':
    case 'attendance_notice_acknowledged':
      return audience.family
        ? familyPath(undefined, 'attendance')
        : '/learning/attendance';
    case 'attendance_absence_recorded':
      return familyPath(undefined, 'attendance');
    case 'enrollment_changed':
      if (subject.family) return '/family';
      return subject.state === 'active' && subject.classId
        ? recordPath({
            kind: 'class',
            classId: subject.classId,
            view: { as: 'learner' },
          })
        : '/learning';
    case 'private_class_message': {
      const query = new URLSearchParams({
        classId: subject.classId,
        thread: subject.threadId,
      });
      return `/messages?${query.toString()}`;
    }
    case 'private_message':
      return `/messages?${new URLSearchParams({ thread: subject.threadId }).toString()}`;
    case 'message_reported':
      return '/messages';
    case 'safety_alert':
      // Managers cannot open an alert; they can see who is on the team.
      if (subject.stage === 'unattended') return '/people';
      return `/student-services/safeguarding?${new URLSearchParams({ alert: subject.reportId }).toString()}`;
    case 'health_update_submitted':
      return subject.stage === 'unattended'
        ? '/people'
        : enrollmentQueuePath('health');
    case 'health_update_reviewed':
      return subject.family
        ? familyPath(subject.learnerId, 'health')
        : '/learning/support';
    case 'health_visit_recorded':
      return familyPath(subject.learnerId, 'health');
    case 'support_referral_submitted':
      return subject.stage === 'unattended'
        ? '/people'
        : '/student-services?section=support';
    case 'support_referral_answered':
      return '/work';
    case 'custody_release_requested':
      return subject.stage === 'unattended' ? '/people' : custodyHoldsPath;
    case 'custody_release_decided':
      return custodyHoldsPath;
    case 'safety_alert_reply':
      return `/learning/support?${new URLSearchParams({ alert: subject.reportId }).toString()}`;
    case 'admission_submitted':
    case 'admission_offer_responded':
      return `/enrollments?application=${encodeURIComponent(subject.applicationId)}`;
    case 'admission_decided':
    case 'admission_offer_changed':
    case 'admission_information_requested':
      return subject.family
        ? '/family?section=applications'
        : '/learning?section=applications';
    case 'requirement_changed':
      return subject.family
        ? familyPath(undefined, 'programs')
        : '/learning?section=programs';
    case 'assessment_scorer_appointed':
      return scoringPath(subject.scoringAssignmentId, subject.classId);
    case 'assessment_access_granted':
      return learnerAssessmentPath(subject.classId, subject.administrationId);
    case 'purchase_fulfilled':
    case 'purchase_refunded':
      return '/me/settings/purchases';
    case 'report_card':
      return subject.family
        ? familyPath(undefined, 'report-cards')
        : '/learning/report-cards';
    case 'learning_credential':
      return subject.family
        ? familyPath(undefined, 'credentials')
        : '/learning/credentials';
    case 'grade':
      return subject.family
        ? `/family/classes/${encodeURIComponent(subject.classId)}/grades`
        : `/learning/classes/${encodeURIComponent(subject.classId)}?view=grades`;
    case 'account_new_sign_in':
      return `/me/settings/security?review=${encodeURIComponent(subject.sessionId)}`;
    case 'account_signed_out_by_administrator':
      return '/me/settings/security';
    case 'class_announcement':
      return `/classes/${encodeURIComponent(subject.classId)}/announcements`;
    case 'organization_alert':
      return recordPath({ kind: 'alert', alertId: subject.alertId });
    case 'safeguarding_report':
      // Managers cannot open the report; they can see who is on the team.
      return subject.stage === 'unattended'
        ? '/people'
        : '/student-services/safeguarding';
  }
}

function calendarStart(startsAt: string): string {
  const date = new Date(startsAt);
  return Number.isNaN(date.getTime())
    ? 'soon'
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
}

function calendarSubject(
  subject: Extract<
    NotificationSubject,
    { type: 'calendar_change' | 'calendar_reminder' }
  >,
  className: string | undefined,
): string {
  if (subject.context === 'appointment') return 'An appointment';
  if (subject.context === 'organization_event') return 'An event';
  if (subject.context === 'study_group') {
    return subject.family
      ? 'A study group session for a learner you support'
      : 'A study group session';
  }
  return subject.family
    ? 'A class session for a learner you support'
    : className
      ? `A ${className} session`
      : 'A class session';
}

/** Said of a meeting with Becomuna-hosted video. */
function online(subject: { online?: true }): string {
  return subject.online ? ' It has online video.' : '';
}

/** The stored title, naming who wrote or which event it is when known. */
function presentedTitle(
  subject: NotificationSubject,
  context: NotificationContext,
): string {
  const title = notificationTitle(subject);
  switch (subject.type) {
    case 'private_message':
    case 'private_class_message':
      return context.personName ? `${title} from ${context.personName}` : title;
    case 'class_announcement':
    case 'assignment_due':
    case 'work_reopened':
    case 'calendar_change':
    case 'calendar_reminder':
    case 'grade':
      return context.title ? `${title}: ${context.title}` : title;
    default:
      return title;
  }
}

function notificationBody(
  subject: NotificationSubject | undefined,
  context: NotificationContext,
): string {
  const inClass = context.className ? ` in ${context.className}` : '';
  switch (subject?.type) {
    case 'conference_booking':
      return 'Your conference booking is recorded.';
    case 'conference_class_clash':
      return `You now have a class during your conference on ${calendarStart(subject.startsAt)}. Move or cancel the conference.`;
    case 'study_group_invited':
      return subject.needsPermission
        ? 'You are invited to a study group. A guardian has to give permission before you join.'
        : 'You are invited to a study group. Open it to join or decline.';
    case 'study_group_permission_requested':
      return 'A child you support is invited to a study group. They can join only if you give permission.';
    case 'study_group_permission_granted':
      return 'A guardian gave permission for your study group. If you have not joined yet, open it and accept the invitation.';
    case 'calendar_change': {
      const what = calendarSubject(subject, context.className);
      if (subject.change === 'invited') {
        return `You are invited to an event on ${calendarStart(subject.startsAt)}.${online(subject)}`;
      }
      if (subject.change === 'scheduled') {
        return `${what} is planned for ${calendarStart(subject.startsAt)}.`;
      }
      return subject.change === 'cancelled'
        ? `${what} was cancelled.`
        : `${what} moved to ${calendarStart(subject.startsAt)}.`;
    }
    case 'assignment_due':
      return `An assignment${inClass} is due ${calendarStart(subject.dueAt)}.`;
    case 'work_reopened':
      return `${subject.returned ? 'Your work was returned with a note. Send it again' : 'You can still send this work'} by ${calendarStart(subject.submitBy)}.`;
    case 'site_compliance':
      return subject.stage === 'expired'
        ? `${subject.title} expired on ${subject.expiresOn}. Renew it and update the site's documents.`
        : `${subject.title} expires on ${subject.expiresOn}. Start the renewal now.`;
    case 'launch_approval':
      return subject.stage === 'ending'
        ? `${subject.siteName}'s launch approval ends on ${subject.endsOn}. Ask again now so its web address stays open.`
        : `${subject.siteName}'s launch approval ${subject.stage === 'ended' ? `ended on ${subject.endsOn}` : 'was withdrawn'}. Its web address is closed and it cannot add programs or classes. Classes already running continue.`;
    case 'calendar_reminder':
      return subject.lead === 'PT1H'
        ? `${calendarSubject(subject, context.className)} starts in about an hour.${online(subject)}`
        : `${calendarSubject(subject, context.className)} starts ${calendarStart(subject.startsAt)}.${online(subject)}`;
    case 'attendance_excuse_reviewed':
      return 'A reviewer decided an absence excuse request.';
    case 'attendance_notice_acknowledged':
      return 'Staff acknowledged an advance absence notice.';
    case 'attendance_absence_recorded':
      return `A learner you support was recorded absent on ${subject.attendanceDate}.`;
    case 'enrollment_changed':
      return subject.family
        ? 'An enrollment for a learner you support changed.'
        : `Your enrollment${inClass} changed.`;
    case 'private_class_message':
      return context.title
        ? `In your ${context.className ? `${context.className} ` : 'Class '}conversation “${context.title}”.`
        : `You have a new message in a ${context.className ?? 'Class'} conversation.`;
    case 'private_message':
      return context.title
        ? `In your conversation “${context.title}”.`
        : 'Someone sent you a private message.';
    case 'safety_alert_reply':
      // A child may share a screen with the person they asked for help about.
      return 'You have a new reply.';
    case 'safety_alert':
      return subject.stage === 'unattended'
        ? 'Nobody on the safeguarding team has answered a safety alert. Contact them now.'
        : subject.stage === 'overdue'
          ? 'A learner is still waiting for an answer. Open the alert now.'
          : 'A learner asked for help. Open the alert now.';
    case 'message_reported':
      return 'Someone reported a message. Review it and decide what to do.';
    case 'admission_submitted':
      return 'An application is ready for review.';
    case 'admission_offer_responded':
      return subject.state === 'accepted'
        ? 'An applicant accepted their admission offer.'
        : 'An applicant declined their admission offer.';
    case 'admission_decided':
      return subject.family
        ? 'A decision was made on an application for a learner you support.'
        : 'A decision was made on your application.';
    case 'admission_offer_changed':
      return subject.family
        ? 'An admission offer for a learner you support is no longer open.'
        : 'Your admission offer is no longer open.';
    case 'admission_information_requested':
      return subject.family
        ? 'The registrar needs more information for an application of a learner you support.'
        : 'The registrar needs more information for your application.';
    case 'requirement_changed':
      return subject.family
        ? 'A program requirement for a learner you support changed.'
        : 'A program requirement changed.';
    case 'assessment_scorer_appointed':
      return `You were appointed to score an assessment${inClass}.`;
    case 'assessment_access_granted':
      return `An assessment${inClass} is open for you to take.`;
    case 'purchase_fulfilled':
      return 'Your purchase is complete and your access is active.';
    case 'purchase_refunded':
      return 'The payment provider confirmed a refund for your purchase.';
    case 'report_card':
      return subject.family
        ? 'A report card for a learner you support changed.'
        : 'A report card changed.';
    case 'learning_credential':
      return subject.family
        ? 'A credential for a learner you support changed.'
        : 'A credential changed.';
    case 'grade': {
      if (subject.event === 'missing') {
        return subject.family
          ? `Work for ${context.personName ?? 'a learner you support'} is recorded as missing.`
          : `Work${inClass} is recorded as missing.`;
      }
      const what =
        subject.event === 'feedback'
          ? 'New feedback is'
          : subject.event === 'corrected'
            ? 'An updated grade is'
            : 'A new grade is';
      return subject.family
        ? `${what} available for ${context.personName ?? 'a learner you support'}.`
        : `${what} available${inClass}.`;
    }
    case 'account_new_sign_in':
      return `Your account was signed in on a new device ${calendarStart(subject.signedInAt)}. If this was not you, choose This wasn't me to sign it out.`;
    case 'account_signed_out_by_administrator':
      return subject.revokedCount === 1
        ? 'An organization administrator signed you out of 1 session.'
        : `An organization administrator signed you out of ${subject.revokedCount} sessions.`;
    case 'class_announcement':
      return context.className
        ? `${context.personName ?? 'A teacher'} posted this in ${context.className}.`
        : subject.family
          ? 'A learner you support has a new class announcement.'
          : 'Your class posted an announcement.';
    case 'organization_alert':
      return 'Read this urgent notice now.';
    case 'health_update_submitted':
      return subject.stage === 'unattended'
        ? 'Nobody has reviewed a health update from a family. Make sure someone can.'
        : subject.stage === 'overdue'
          ? 'A family is still waiting for this review. It may include allergies or medication.'
          : 'A family sent health information. It may include allergies or medication.';
    case 'health_update_reviewed':
      return subject.state === 'accepted'
        ? 'The school added your update to the health profile.'
        : 'The school returned your health update. Read its note and send it again.';
    case 'health_visit_recorded':
      return 'The school recorded a health visit for a child you support. Contact the school to ask about it.';
    case 'support_referral_submitted':
      return subject.stage === 'unattended'
        ? 'Nobody has taken up a support referral. Make sure someone can.'
        : subject.stage === 'overdue'
          ? 'Nobody has taken up this support referral yet.'
          : 'Someone referred a student for support.';
    case 'support_referral_answered':
      return subject.state === 'accepted'
        ? 'A coordinator took up your referral.'
        : subject.state === 'declined'
          ? 'A coordinator declined your referral. Ask them what to do next.'
          : 'The support you referred a student for is complete.';
    case 'custody_release_requested':
      return subject.stage === 'unattended'
        ? 'Nobody has reviewed a request to lift a custody hold. The student cannot be released to anyone until it is decided.'
        : 'A colleague asked to lift a custody hold. A second person must check the evidence.';
    case 'custody_release_decided':
      return subject.state === 'approved'
        ? 'A colleague approved lifting the custody hold.'
        : 'A colleague declined. The custody hold stays in effect.';
    case 'safeguarding_report':
      return subject.stage === 'unattended'
        ? 'Nobody on the safeguarding team has taken up a safety report. Contact them now. The report itself stays with the team.'
        : subject.stage === 'overdue'
          ? 'Nobody has taken up this safety report yet. Review it now.'
          : 'Someone sent a safety report. Review it now.';
    default:
      return 'Open the related workspace for details.';
  }
}

function actionLabel(subject: NotificationSubject): string {
  switch (subject.type) {
    case 'conference_booking':
    case 'conference_class_clash':
      return 'View conferences';
    case 'assignment_due':
      return 'View assignments';
    case 'work_reopened':
      return 'Open assignment';
    case 'site_compliance':
      return 'Open site documents';
    case 'launch_approval':
      return 'Open launch approval';
    case 'study_group_invited':
    case 'study_group_permission_granted':
      return 'Open study groups';
    case 'study_group_permission_requested':
      return 'Review permission';
    case 'calendar_change':
    case 'calendar_reminder':
      if (
        subject.online &&
        !(
          subject.type === 'calendar_change' && subject.change === 'cancelled'
        ) &&
        (subject.context === 'appointment' ||
          subject.context === 'organization_event')
      ) {
        return 'Join video';
      }
      return subject.context === 'appointment'
        ? 'View appointment'
        : subject.context === 'organization_event'
          ? 'View event'
          : subject.family
            ? 'Open family'
            : subject.context === 'study_group'
              ? 'Open study groups'
              : 'Open class';
    case 'attendance_excuse_reviewed':
    case 'attendance_notice_acknowledged':
    case 'attendance_absence_recorded':
      return 'View attendance';
    case 'enrollment_changed':
      return subject.family ? 'Open family' : 'Open learning';
    case 'private_class_message':
    case 'private_message':
    case 'safety_alert_reply':
      return 'Open conversation';
    case 'safety_alert':
      return subject.stage === 'unattended'
        ? 'See people'
        : 'Open safety alert';
    case 'health_update_submitted':
    case 'support_referral_submitted':
    case 'custody_release_requested':
      return subject.stage === 'unattended'
        ? 'See people'
        : subject.type === 'health_update_submitted'
          ? 'Review health update'
          : subject.type === 'support_referral_submitted'
            ? 'Open support referrals'
            : 'Review request';
    case 'health_update_reviewed':
    case 'health_visit_recorded':
      return 'Open health information';
    case 'support_referral_answered':
      return 'Open work queue';
    case 'custody_release_decided':
      return 'Open custody holds';
    case 'message_reported':
      return 'Review report';
    case 'admission_submitted':
    case 'admission_offer_responded':
      return 'Review application';
    case 'admission_decided':
    case 'admission_offer_changed':
      return 'View application';
    case 'admission_information_requested':
      return 'Update application';
    case 'requirement_changed':
      return 'View program progress';
    case 'assessment_scorer_appointed':
      return 'Open scoring assignment';
    case 'assessment_access_granted':
      return 'Take assessment';
    case 'purchase_fulfilled':
    case 'purchase_refunded':
      return 'View purchases';
    case 'report_card':
      return 'View report cards';
    case 'learning_credential':
      return 'View credentials';
    case 'grade':
      return subject.event === 'feedback' ? 'View feedback' : 'View grades';
    case 'account_new_sign_in':
      return 'Review this sign-in';
    case 'account_signed_out_by_administrator':
      return 'Review sign-ins';
    case 'class_announcement':
      return 'Read announcement';
    case 'organization_alert':
      return 'Read alert';
    case 'safeguarding_report':
      return subject.stage === 'unattended' ? 'See people' : 'Review report';
  }
}

/** Maps a stored notification to the Brentwood feed item it is presented as. */
export function presentNotification(
  notification: StoredNotification,
  audience: NotificationAudience,
): NotificationItem {
  const subject = classifyNotification(notification);
  const category = notificationCategory(subject);
  // An API release before this field sends none.
  const context = notification.context ?? {};
  return {
    id: notification.id,
    title: subject ? presentedTitle(subject, context) : 'Notification',
    body: notificationBody(subject, context),
    occurredAt: notification.createdAt,
    status:
      notification.state === 'archived' ? 'dismissed' : notification.state,
    ...(category ? { category } : {}),
    ...(subject
      ? {
          href: notificationDestination(subject, audience),
          actionLabel: actionLabel(subject),
          priority: notificationPriority(subject),
        }
      : {}),
  };
}
