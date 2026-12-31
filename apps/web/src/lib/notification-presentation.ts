import { dayLabel, dayOf, isDay } from './calendar-time.js';
import {
  classifyNotification,
  notificationCategory,
  notificationTitle,
  notificationPriority,
  type NotificationSubject,
  type SessionStaffChange,
  type WorkspaceExperience,
  type paths,
} from '@becomuna/sdk';
import type { NotificationItem } from '@becomuna/brentwood';
import { learnerAssessmentPath, scoringPath } from './assessment-governance.js';
import { custodyReleasePath } from './child-release.js';
import { enrollmentQueuePath } from './enrollment-queues.js';
import { familyPath } from './family.js';
import { formatDateTime } from './format.js';
import { recordPath } from './record-routes.js';
import { learnerSupportPath, supportCaseloadPath } from './student-support.js';

export type StoredNotification =
  paths['/api/v1/me/notifications']['get']['responses'][200]['content']['application/json']['items'][number];

/** Names the API could read for this person; any of them may be missing. */
type NotificationContext = NonNullable<StoredNotification['context']>;

export interface NotificationAudience {
  /** The workspace holds a guardian relationship, so family routes apply. */
  family: boolean;
}

/** A list opened at the one request the notification is about. */
function atRequest(path: string, requestId: string): string {
  return `${path}${path.includes('?') ? '&' : '?'}request=${encodeURIComponent(requestId)}`;
}

/** The day of an instant in the viewer's time zone, as the calendar takes it. */
function calendarDate(instant: string): string {
  return Number.isNaN(Date.parse(instant)) ? '' : dayOf(instant);
}

/** A child's class session in the guardian's calendar, or the day it is on. */
function familySessionPath(startsAt: string, rowId?: string): string {
  const date = calendarDate(startsAt);
  return rowId
    ? `/calendar/family/${encodeURIComponent(rowId)}?date=${date}`
    : `/calendar?view=day&date=${date}`;
}

/** Application route for a classified notification; the route itself enforces access. */
export function notificationDestination(
  subject: NotificationSubject,
  audience: NotificationAudience,
  context: NotificationContext = {},
): string {
  const { learnerId } = context;
  switch (subject.type) {
    case 'conference_booking':
      return recordPath({
        kind: 'conference',
        conferenceId: subject.bookingId,
      });
    case 'conference_class_clash':
      return recordPath({ kind: 'conference-at', startsAt: subject.startsAt });
    case 'session_staff_change':
      return subject.change === 'room' || subject.change === 'substitute'
        ? `/sessions/${encodeURIComponent(subject.classSessionId)}`
        : '/facilitation';
    case 'assignment_due':
    case 'work_reopened':
      return recordPath({
        kind: 'assignment',
        classId: subject.classId,
        assignmentId: subject.assignmentId,
      });
    case 'class_starting':
      return subject.family
        ? familySessionPath(subject.startsAt)
        : `/learning/classes/${encodeURIComponent(subject.classId)}?view=schedule`;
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
      if (subject.family) {
        return subject.context === 'class_session'
          ? familySessionPath(subject.startsAt, context.calendarRowId)
          : familyPath(learnerId);
      }
      return subject.classId
        ? `/learning/classes/${encodeURIComponent(subject.classId)}?view=${subject.context === 'study_group' ? 'study-groups' : 'schedule'}`
        : '/learning';
    case 'attendance_excuse_reviewed':
    case 'attendance_notice_acknowledged':
      return learnerId || audience.family
        ? familyPath(learnerId, 'attendance')
        : '/learning/attendance';
    case 'attendance_absence_recorded':
    case 'attendance_letter_sent':
      return familyPath(learnerId, 'attendance');
    case 'enrollment_changed':
      if (subject.family) return familyPath(learnerId);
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
      return atRequest('/messages', subject.reportId);
    case 'safety_alert':
      // Managers cannot open an alert; they can see who is on the team.
      if (subject.stage === 'unattended') return '/people';
      return `/student-services/safeguarding?${new URLSearchParams({ alert: subject.reportId }).toString()}`;
    case 'health_update_submitted':
      return subject.stage === 'unattended'
        ? '/people'
        : atRequest(enrollmentQueuePath('health'), subject.itemId);
    case 'health_update_reviewed':
      return subject.family
        ? familyPath(subject.learnerId, 'health')
        : '/learning/support';
    case 'health_visit_recorded':
      return familyPath(subject.learnerId, 'health');
    case 'support_referral_submitted':
      return subject.stage === 'unattended'
        ? '/people'
        : atRequest(supportCaseloadPath, subject.itemId);
    case 'support_referral_answered':
      // A teacher opens the student in the class they share; a coordinator
      // opens the student's support. Without access any more, their classes.
      if (!learnerId) return '/teaching';
      return context.classId
        ? `/teaching/classes/${encodeURIComponent(context.classId)}/support/${encodeURIComponent(learnerId)}`
        : learnerSupportPath(learnerId);
    case 'custody_release_requested':
      return subject.stage === 'unattended'
        ? '/people'
        : custodyReleasePath(subject.itemId);
    case 'custody_release_decided':
      return custodyReleasePath(subject.itemId);
    case 'safety_alert_reply':
      return `/learning/support?${new URLSearchParams({ alert: subject.reportId }).toString()}`;
    case 'class_seat_offered':
      return `/register/${encodeURIComponent(subject.classId)}${
        subject.family && learnerId
          ? `?personId=${encodeURIComponent(learnerId)}`
          : ''
      }`;
    case 'prospect_asked':
      return atRequest(enrollmentQueuePath('inquiries'), subject.prospectId);
    case 'recognition_requested':
      return enrollmentQueuePath('recognition');
    case 'admission_submitted':
    case 'admission_offer_responded':
      return `/enrollments?application=${encodeURIComponent(subject.applicationId)}`;
    case 'admission_decided':
    case 'admission_offer_changed':
    case 'admission_information_requested':
    case 'application_waiting':
    case 'offer_ending':
      return subject.family
        ? '/family?section=applications'
        : '/learning?section=applications';
    case 'requirement_changed':
      return subject.family
        ? familyPath(learnerId, 'programs')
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
        ? familyPath(learnerId, 'report-cards')
        : '/learning/report-cards';
    case 'learning_credential':
      return subject.family
        ? familyPath(learnerId, 'credentials')
        : '/learning/credentials';
    case 'grade':
      return subject.family
        ? recordPath({
            kind: 'class',
            classId: subject.classId,
            view: {
              as: 'family-grades',
              ...(learnerId ? { learnerId } : {}),
            },
          })
        : `/learning/classes/${encodeURIComponent(subject.classId)}?view=grades`;
    case 'account_new_sign_in':
      return `/me/settings/security?review=${encodeURIComponent(subject.sessionId)}`;
    case 'account_signed_out_by_administrator':
      return '/me/settings/security';
    case 'class_announcement':
      return `/classes/${encodeURIComponent(subject.classId)}/announcements`;
    case 'organization_announcement':
      return `/messages?${new URLSearchParams({ box: 'announcements', announcement: subject.announcementId }).toString()}`;
    case 'organization_alert':
      return recordPath({ kind: 'alert', alertId: subject.alertId });
    case 'safeguarding_report':
      // Managers cannot open the report; they can see who is on the team.
      return subject.stage === 'unattended'
        ? '/people'
        : atRequest('/student-services/safeguarding', subject.reportId);
  }
}

/** The workspace a notification's page opens in, where it needs one. */
export interface NotificationWorkspace {
  organizationId?: string;
  operationId?: string;
  experience?: WorkspaceExperience;
}

/** Pages that open only in one kind of workspace; the routes enforce it. */
const experiencePages: readonly [RegExp, WorkspaceExperience][] = [
  [/^\/learning(?:[/?]|$)/, 'learner'],
  [/^\/family(?:[/?]|$)/, 'family'],
  [/^\/teaching\/classes\//, 'instructional'],
  [/^\/teaching(?:[?]|$)/, 'teacher'],
  [/^\/assessment-scoring\//, 'scorer'],
];

/** Read from the notification itself and the page it opens. */
export function notificationWorkspace(
  subject: NotificationSubject,
  destination: string,
): NotificationWorkspace {
  // The person's own account and calendar open from every workspace.
  if (/^\/(?:me|calendar)[/?]/.test(destination)) return {};
  const experience = experiencePages.find(([page]) =>
    page.test(destination),
  )?.[1];
  return {
    ...('organizationId' in subject
      ? { organizationId: subject.organizationId }
      : {}),
    ...('operationId' in subject ? { operationId: subject.operationId } : {}),
    ...(experience ? { experience } : {}),
  };
}

function calendarStart(startsAt: string): string {
  return formatDateTime(startsAt, { empty: 'soon' });
}

function calendarSubject(
  subject: Extract<
    NotificationSubject,
    { type: 'calendar_change' | 'calendar_reminder' }
  >,
  className: string | undefined,
  learnerName: string | undefined,
): string {
  if (subject.context === 'appointment') return 'An appointment';
  if (subject.context === 'organization_event') return 'An event';
  if (subject.context === 'study_group') {
    return subject.family
      ? 'A study group session for a learner you support'
      : 'A study group session';
  }
  if (subject.family) {
    return className && learnerName
      ? `A session of ${className} for ${learnerName}`
      : 'A class session for a learner you support';
  }
  return className ? `A session of ${className}` : 'A class session';
}

/** Said of a meeting with Becomuna-hosted video. */
function online(subject: { online?: true }): string {
  return subject.online ? ' It has online video.' : '';
}

/** A date without a time, which no time zone may move to another day. */
function calendarDay(day: string): string {
  return isDay(day)
    ? dayLabel(day, { weekday: 'long', month: 'long', day: 'numeric' })
    : day;
}

/** The stored title, saying who and what when the reader may know it. */
function presentedTitle(
  subject: NotificationSubject,
  context: NotificationContext,
): string {
  const title = notificationTitle(subject);
  const { personName, learnerName, preview } = context;
  switch (subject.type) {
    case 'private_message':
    case 'private_class_message':
      if (personName && preview) return `${personName}: “${preview}”`;
      return personName ? `${title} from ${personName}` : title;
    case 'attendance_absence_recorded':
      return learnerName ? `${learnerName} was marked absent` : title;
    case 'attendance_letter_sent':
    case 'safety_alert':
      return learnerName ? `${title}: ${learnerName}` : title;
    case 'message_reported':
      return personName ? `${personName} reported a message` : title;
    case 'study_group_permission_requested':
      return learnerName && context.title
        ? `${learnerName} needs your permission to join ${context.title}`
        : title;
    case 'admission_information_requested':
      return learnerName
        ? `More information needed for ${learnerName}'s application`
        : title;
    case 'class_starting':
      return context.className
        ? `${context.className} starts ${calendarStart(subject.startsAt)}`
        : title;
    case 'application_waiting':
    case 'offer_ending':
      return context.title ? `${title}: ${context.title}` : title;
    case 'class_announcement':
    case 'organization_announcement':
    case 'organization_alert':
    case 'assignment_due':
    case 'work_reopened':
    case 'calendar_change':
    case 'calendar_reminder':
    case 'study_group_invited':
    case 'study_group_permission_granted':
      return context.title ? `${title}: ${context.title}` : title;
    case 'report_card':
      return learnerName ? `${title} for ${learnerName}` : title;
    case 'learning_credential':
    case 'class_seat_offered':
    case 'grade': {
      const whose = learnerName ? `${title} for ${learnerName}` : title;
      return context.title ? `${whose}: ${context.title}` : whose;
    }
    case 'conference_booking':
    case 'attendance_excuse_reviewed':
    case 'attendance_notice_acknowledged':
    case 'enrollment_changed':
    case 'requirement_changed':
    case 'admission_submitted':
    case 'admission_decided':
    case 'admission_offer_responded':
    case 'admission_offer_changed':
    case 'health_update_submitted':
    case 'health_update_reviewed':
    case 'health_visit_recorded':
    case 'custody_release_requested':
    case 'custody_release_decided':
    case 'support_referral_answered':
      return learnerName ? `${title}: ${learnerName}` : title;
    default:
      return title;
  }
}

function notificationBody(
  subject: NotificationSubject | undefined,
  context: NotificationContext,
): string {
  const inClass = context.className ? ` in ${context.className}` : '';
  /** The program of an enrollment, requirement or application. */
  const inProgram = context.title ? ` in ${context.title}` : '';
  const toProgram = context.title ? ` to ${context.title}` : '';
  const learner = context.learnerName ?? 'a learner you support';
  const ofLearner = context.learnerName ? ` of ${context.learnerName}` : '';
  const onLearner = context.learnerName ? ` on ${context.learnerName}` : '';
  const onDay = context.day ? ` for ${calendarDay(context.day)}` : '';
  switch (subject?.type) {
    case 'conference_booking':
      return context.title && context.startsAt
        ? `${context.title}, ${calendarStart(context.startsAt)}.`
        : 'Your conference booking is recorded.';
    case 'conference_class_clash':
      return `You now have a class during your conference on ${calendarStart(subject.startsAt)}. Move or cancel the conference.`;
    case 'session_staff_change':
      return sessionStaffBody(subject.change, calendarStart(subject.startsAt));
    case 'study_group_invited':
      return subject.needsPermission
        ? 'You are invited to a study group. A guardian has to give permission before you join.'
        : 'You are invited to a study group. Open it to join or decline.';
    case 'study_group_permission_requested':
      return `${context.learnerName ?? 'A child you support'} is invited to a study group${inClass}. They can join only if you give permission.`;
    case 'study_group_permission_granted':
      return 'A guardian gave permission for your study group. If you have not joined yet, open it and accept the invitation.';
    case 'calendar_change': {
      const what = calendarSubject(
        subject,
        context.className,
        context.learnerName,
      );
      if (subject.change === 'invited') {
        return `You are invited to an event on ${calendarStart(subject.startsAt)}.${online(subject)}`;
      }
      if (subject.change === 'scheduled') {
        return `${what} is planned for ${calendarStart(subject.startsAt)}.`;
      }
      if (subject.sessions) {
        const many = `${subject.sessions} ${context.className ? `${context.className} ` : 'class '}sessions${subject.family ? ` for ${context.learnerName ?? 'a learner you support'}` : ''}`;
        return subject.change === 'cancelled'
          ? `${many} were cancelled, the first on ${calendarStart(subject.startsAt)}.`
          : `${many} moved. The first is now ${calendarStart(subject.startsAt)}.`;
      }
      return subject.change === 'cancelled'
        ? `${what} on ${calendarStart(subject.startsAt)} was cancelled.`
        : `${what} moved to ${calendarStart(subject.startsAt)}.`;
    }
    case 'assignment_due':
      return `An assignment${inClass} is due ${calendarStart(subject.dueAt)}.`;
    case 'class_starting':
      return subject.family
        ? `A class of a learner you support starts ${calendarStart(subject.startsAt)}. Check where it meets and what to bring.`
        : `Your class starts ${calendarStart(subject.startsAt)}. Check where it meets and what to bring.`;
    case 'application_waiting':
      return subject.family
        ? `The application${toProgram} for ${learner} waits for information the registrar asked for. Add it and send the application again.`
        : `Your application${toProgram} waits for information the registrar asked for. Add it and send the application again.`;
    case 'offer_ending':
      return subject.family
        ? `Answer the admission offer${toProgram} for ${learner} before ${calendarStart(subject.endsAt)}.`
        : `Answer your admission offer${toProgram} before ${calendarStart(subject.endsAt)}.`;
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
        ? `${calendarSubject(subject, context.className, context.learnerName)} starts in about an hour.${online(subject)}`
        : `${calendarSubject(subject, context.className, context.learnerName)} starts ${calendarStart(subject.startsAt)}.${online(subject)}`;
    case 'attendance_excuse_reviewed':
      return subject.decision === 'approved'
        ? `The absence excuse${onDay} was approved.`
        : `The absence excuse${onDay} was declined.`;
    case 'attendance_notice_acknowledged':
      return `Staff have seen the absence notice${onDay}.`;
    case 'attendance_absence_recorded':
      return context.learnerName
        ? `Absent on ${calendarDay(subject.attendanceDate)}.`
        : `A learner you support was marked absent on ${calendarDay(subject.attendanceDate)}.`;
    case 'attendance_letter_sent':
      return `The school sent a letter about ${learner}’s absences.`;
    case 'enrollment_changed':
      return subject.family
        ? `The enrollment of ${learner}${inProgram} changed.`
        : subject.state === 'active'
          ? `You are enrolled${inClass || inProgram}.`
          : `Your enrollment${inClass || inProgram} changed.`;
    case 'private_class_message':
    case 'private_message': {
      const where = [
        ...(context.title ? [`Conversation: ${context.title}`] : []),
        ...(context.className ? [context.className] : []),
      ];
      if (where.length) return where.join(' · ');
      return subject.type === 'private_message'
        ? 'Someone sent you a private message.'
        : 'You have a new message in a Class conversation.';
    }
    case 'safety_alert_reply':
      // A child may share a screen with the person they asked for help about.
      return 'You have a new reply.';
    case 'safety_alert':
      return subject.stage === 'unattended'
        ? 'Nobody on the safeguarding team has answered a safety alert. Contact them now.'
        : subject.stage === 'overdue'
          ? `${context.learnerName ?? 'A learner'} is still waiting for an answer. Open the alert now.`
          : `${context.learnerName ?? 'A learner'} asked for help. Open the alert now.`;
    case 'message_reported':
      return context.preview
        ? `${context.title ? `From ${context.title}: ` : ''}“${context.preview}”`
        : 'Someone reported a message. Review it and decide what to do.';
    case 'class_seat_offered': {
      const until = context.endsAt
        ? ` until ${calendarStart(context.endsAt)}`
        : ' for a short time';
      return subject.family
        ? `A seat${context.title ? ` in ${context.title}` : ''} is held for ${learner}${until}. Take it or let it go.`
        : `A seat${context.title ? ` in ${context.title}` : ''} is held for you${until}. Take it or let it go.`;
    }
    case 'prospect_asked':
      return 'Someone asked about a program or wants to hear from you. Answer them, and write down what you did.';
    case 'recognition_requested':
      return 'A learner asks to count learning they did elsewhere. Look at what they sent, then decide.';
    case 'admission_submitted':
      return `An application${toProgram} is ready for review.`;
    case 'admission_offer_responded':
      return subject.state === 'accepted'
        ? `${context.learnerName ?? 'An applicant'} accepted their admission offer${toProgram}.`
        : `${context.learnerName ?? 'An applicant'} declined their admission offer${toProgram}.`;
    case 'admission_decided':
      return subject.family
        ? `A decision was made on the application${toProgram} for ${learner}.`
        : `A decision was made on your application${toProgram}.`;
    case 'admission_offer_changed':
      return subject.family
        ? `The admission offer${toProgram} for ${learner} is no longer open.`
        : `Your admission offer${toProgram} is no longer open.`;
    case 'admission_information_requested':
      return subject.family
        ? `The registrar needs more information for the application${toProgram} for ${learner}.`
        : `The registrar needs more information for your application${toProgram}.`;
    case 'requirement_changed':
      if (subject.state === 'recognized')
        return `Learning ${subject.family ? learner : 'you'} did elsewhere now counts toward a requirement${inProgram}.`;
      if (subject.state === 'not_recognized')
        return `The school did not count the earlier learning${subject.family ? ` of ${learner}` : ''} toward a requirement${inProgram}. The program shows why.`;
      if (subject.state === 'recognition_ended')
        return `Earlier learning${subject.family ? ` of ${learner}` : ''} no longer counts toward a requirement${inProgram}. The program shows why.`;
      return subject.family
        ? `A requirement${inProgram} for ${learner} changed.`
        : `A requirement${inProgram} changed.`;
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
        ? `A report card for ${learner} changed${inClass}.`
        : `A report card changed${inClass}.`;
    case 'learning_credential':
      return subject.family
        ? `A credential for ${learner} changed.`
        : 'A credential changed.';
    case 'grade': {
      if (subject.event === 'missing') {
        return subject.family
          ? `Work for ${learner} is recorded as missing.`
          : `Work${inClass} is recorded as missing.`;
      }
      const what =
        subject.event === 'feedback'
          ? 'New feedback is'
          : subject.event === 'corrected'
            ? 'An updated grade is'
            : 'A new grade is';
      return subject.family
        ? `${what} available for ${learner}.`
        : `${what} available${inClass}.`;
    }
    case 'account_new_sign_in':
      return `Your account was signed in on a new device ${calendarStart(subject.signedInAt)}. If this was not you, choose This wasn't me to sign it out.`;
    case 'account_signed_out_by_administrator':
      return subject.revokedCount === 1
        ? 'An organization administrator signed you out of 1 session.'
        : `An organization administrator signed you out of ${subject.revokedCount} sessions.`;
    case 'class_announcement':
      if (context.preview && context.className) {
        return `${context.personName ?? 'A teacher'} in ${context.className}: ${context.preview}`;
      }
      return context.className
        ? `${context.personName ?? 'A teacher'} posted this in ${context.className}.`
        : subject.family
          ? 'A learner you support has a new class announcement.'
          : 'Your class posted an announcement.';
    case 'organization_announcement':
      return context.preview ?? 'Your organization posted an announcement.';
    case 'organization_alert':
      return context.preview ?? 'Read this urgent notice now.';
    case 'health_update_submitted':
      return subject.stage === 'unattended'
        ? 'Nobody has reviewed a health update from a family. Make sure someone can.'
        : subject.stage === 'overdue'
          ? `The family${context.learnerName ? ` of ${context.learnerName}` : ''} is still waiting for this review. It may include allergies or medication.`
          : `The family${context.learnerName ? ` of ${context.learnerName}` : ''} sent health information. It may include allergies or medication.`;
    case 'health_update_reviewed':
      return subject.state === 'accepted'
        ? `The school added your update to ${context.learnerName ? `${context.learnerName}'s` : 'the'} health profile.`
        : 'The school returned your health update. Read its note and send it again.';
    case 'health_visit_recorded':
      return `The school recorded a health visit for ${context.learnerName ?? 'a child you support'}. Contact the school to ask about it.`;
    case 'support_referral_submitted':
      return subject.stage === 'unattended'
        ? 'Nobody has taken up a support referral. Make sure someone can.'
        : subject.stage === 'overdue'
          ? 'Nobody has taken up this support referral yet.'
          : 'Someone referred a student for support.';
    case 'support_referral_answered':
      return subject.state === 'accepted'
        ? `A coordinator took up your referral${ofLearner}.`
        : subject.state === 'declined'
          ? `A coordinator declined your referral${ofLearner}. Ask them what to do next.`
          : `The support you referred ${context.learnerName ?? 'a student'} for is complete.`;
    case 'custody_release_requested':
      return subject.stage === 'unattended'
        ? 'Nobody has reviewed a request to lift a custody hold. The student cannot be released to anyone until it is decided.'
        : `${context.personName ?? 'A colleague'} asked to lift the custody hold${onLearner}. A second person must check the evidence.`;
    case 'custody_release_decided':
      return subject.state === 'approved'
        ? `A colleague approved lifting the custody hold${onLearner}.`
        : `A colleague declined. The custody hold${onLearner} stays in effect.`;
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

function sessionStaffBody(change: SessionStaffChange, start: string): string {
  switch (change) {
    case 'room':
      return `You run a room for a class session on ${start}. Open it to see who sits there and take attendance.`;
    case 'room_ended':
      return `You no longer run a room for the class session on ${start}.`;
    case 'substitute':
      return `You teach a class session on ${start} in place of a colleague. Open it to prepare.`;
    case 'replaced':
      return `A colleague teaches the class session on ${start} in your place.`;
  }
}

function actionLabel(subject: NotificationSubject): string {
  switch (subject.type) {
    case 'conference_booking':
    case 'conference_class_clash':
      return 'View conferences';
    case 'session_staff_change':
      return subject.change === 'room' || subject.change === 'substitute'
        ? 'Open session'
        : 'View your sessions';
    case 'assignment_due':
      return 'View assignments';
    case 'class_starting':
      return subject.family ? 'Open calendar' : 'View schedule';
    case 'application_waiting':
      return 'Update application';
    case 'offer_ending':
      return 'Answer offer';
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
            ? subject.context === 'class_session'
              ? 'Open calendar'
              : 'Open family'
            : subject.context === 'study_group'
              ? 'Open study groups'
              : 'Open class';
    case 'attendance_excuse_reviewed':
    case 'attendance_notice_acknowledged':
    case 'attendance_absence_recorded':
    case 'attendance_letter_sent':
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
            ? 'Open referral'
            : 'Review request';
    case 'health_update_reviewed':
    case 'health_visit_recorded':
      return 'Open health information';
    case 'support_referral_answered':
      return 'Open student support';
    case 'custody_release_decided':
      return 'Open custody hold';
    case 'message_reported':
      return 'Review report';
    case 'class_seat_offered':
      return 'Open registration';
    case 'prospect_asked':
      return 'See who asked';
    case 'recognition_requested':
      return 'See who asked';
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
    case 'organization_announcement':
      return 'Read announcement';
    case 'organization_alert':
      return 'Read alert';
    case 'safeguarding_report':
      return subject.stage === 'unattended' ? 'See people' : 'Review report';
  }
}

/** The person whose act this is, shown by name and initials. */
const sentByPerson = new Set<NotificationSubject['type']>([
  'private_message',
  'private_class_message',
  'class_announcement',
  'custody_release_requested',
  'message_reported',
]);

/** Messages of one conversation are shown together. */
function groupOf(subject: NotificationSubject): string | undefined {
  return subject.type === 'private_message' ||
    subject.type === 'private_class_message'
    ? `conversation:${subject.threadId}`
    : undefined;
}

/** The conversation or class whose updates the person can silence. */
export interface MuteSubject {
  kind: 'conversation' | 'class';
  subjectId: string;
}

/** Only updates can be muted, as the API decides again for each one. */
export function muteSubject(
  subject: NotificationSubject,
): MuteSubject | undefined {
  switch (subject.type) {
    case 'private_message':
    case 'private_class_message':
      return { kind: 'conversation', subjectId: subject.threadId };
    case 'class_announcement':
      return { kind: 'class', subjectId: subject.classId };
    case 'grade':
      return subject.event === 'missing'
        ? undefined
        : { kind: 'class', subjectId: subject.classId };
    default:
      return undefined;
  }
}

/** The page that marks a notification read and opens what it is about. */
export function notificationPath(notificationId: string): string {
  return `/notifications/${encodeURIComponent(notificationId)}`;
}

/** Whether the workspace on screen can open a page that needs `workspace`. */
export type OpensHere = (workspace: NotificationWorkspace) => boolean;

/** Maps a stored notification to the Brentwood feed item it is presented as. */
export function presentNotification(
  notification: StoredNotification,
  audience: NotificationAudience,
  opensHere: OpensHere = () => true,
  now: number = Date.now(),
): NotificationItem {
  const subject = classifyNotification(notification);
  const category = notificationCategory(subject);
  const context = notification.context ?? {};
  const groupKey = subject ? groupOf(subject) : undefined;
  const destination = subject
    ? notificationDestination(subject, audience, context)
    : undefined;
  const mute = subject ? muteSubject(subject) : undefined;
  const returns = notification.snoozedUntil
    ? new Date(notification.snoozedUntil).getTime()
    : 0;
  return {
    id: notification.id,
    title: subject ? presentedTitle(subject, context) : 'Notification',
    body: notificationBody(subject, context),
    // One that was put off arrives again when it comes back.
    occurredAt:
      notification.snoozedUntil && returns <= now
        ? notification.snoozedUntil
        : notification.createdAt,
    ...(notification.snoozedUntil && returns > now
      ? { snoozedUntil: notification.snoozedUntil }
      : {}),
    ...(mute
      ? {
          topic: `${mute.kind}:${mute.subjectId}`,
          topicName:
            mute.kind === 'conversation'
              ? 'this conversation'
              : (context.className ?? 'this class'),
          ...(notification.muted ? { topicState: 'muted' as const } : {}),
        }
      : {}),
    status:
      notification.state === 'archived' ? 'dismissed' : notification.state,
    ...(category ? { category } : {}),
    ...(subject && context.personName && sentByPerson.has(subject.type)
      ? { sender: { name: context.personName } }
      : {}),
    ...(groupKey ? { groupKey } : {}),
    ...(subject && destination
      ? {
          // From another workspace, the page that changes to the right one.
          href: opensHere(notificationWorkspace(subject, destination))
            ? destination
            : notificationPath(notification.id),
          actionLabel: actionLabel(subject),
          priority: notificationPriority(subject),
        }
      : {}),
  };
}
