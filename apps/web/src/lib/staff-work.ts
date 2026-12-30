import { enrollmentQueuePath } from './enrollment-queues.js';
import type { paths } from '@becomuna/sdk';
import type { RegistrarApplication } from './admission-queries.js';
import { formatDate, formatDateTime } from './format.js';
import type { HomeTask } from './home-tasks.js';
import {
  launchStudioHref,
  siteSettingsHref,
  type MySite,
} from './site-paths.js';
import { recordPath } from './record-routes.js';
import { localDateKey } from './school-operations.js';
import { officeStatus, type OfficeStudent } from './school-office.js';
import type { SessionITutor, TutoringPurchase } from './tutoring.js';
import { submissionNeedsReview } from './work-queues.js';

type Item<TPath extends keyof paths> = paths[TPath] extends {
  get: {
    responses: {
      200: { content: { 'application/json': { items: (infer T)[] } } };
    };
  };
}
  ? T
  : never;

export type ClassSubmission = Item<'/api/v1/classes/{classId}/submissions'>;
export type FacilitatedSession = Item<'/api/v1/facilitated-sessions'>;
export type RoomDuty = Item<'/api/v1/supervision-assignments'>;
export type AbsenceNotice = Item<'/api/v1/attendance-absence-notices'>;
export type Excuse = Item<'/api/v1/attendance-excuses'>;
export type CourseChange = Item<'/api/v1/course-change-requests'>;
export type RecordsTransfer = Item<'/api/v1/records-transfer-requests'>;
export type SiteWebsite =
  Item<'/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites'>;
export type HoursSession = Item<'/api/v1/learning-hours'>;
export type AttendanceDay = Item<'/api/v1/daily-attendance/period-summary'>;

/**
 * How soon an item needs the person. Only work with a real date is overdue or
 * for today; a request that has no deadline is waiting, however old it is.
 */
export type WorkUrgency = 'overdue' | 'today' | 'waiting';

export type WorkTask = HomeTask & {
  urgency: WorkUrgency;
  /** The date or time it is ordered by, when it has one. */
  since?: string;
};

/** One kind of staff work: what is waiting, and whether that is all of it. */
export interface WorkGroup {
  id: string;
  title: string;
  /** How a count of these reads: one, then several. */
  noun: readonly [string, string];
  items: readonly WorkTask[];
  complete: boolean;
}

/** How far back a session's missing attendance is still shown. */
export const attendanceDays = 14;

const day = 86_400_000;

/** Urgency of work belonging to a local day, both as `YYYY-MM-DD`. */
function dayUrgency(date: string, today: string): WorkUrgency {
  return date < today ? 'overdue' : date === today ? 'today' : 'waiting';
}

const urgencies: readonly { id: WorkUrgency; title: string }[] = [
  { id: 'overdue', title: 'Overdue' },
  { id: 'today', title: 'Today' },
  { id: 'waiting', title: 'Waiting' },
];

function compareSince(a: WorkTask, b: WorkTask) {
  if (!a.since || !b.since) return Number(!a.since) - Number(!b.since);
  return Date.parse(a.since) - Date.parse(b.since);
}

/** What an item is, for a list that mixes kinds. */
export function workKind({ noun: [one] }: Pick<WorkGroup, 'noun'>) {
  return one.charAt(0).toUpperCase() + one.slice(1);
}

/** The Work queue's order: overdue, today, then waiting, oldest first. */
export function workByUrgency(groups: readonly WorkGroup[]) {
  const complete = groups.every((group) => group.complete);
  return urgencies.flatMap(({ id, title }) => {
    const items = groups
      .flatMap((group) =>
        group.items
          .filter((item) => item.urgency === id)
          .map((item) => ({ ...item, kind: workKind(group) })),
      )
      .sort(compareSince);
    return items.length ? [{ id, title, items, complete }] : [];
  });
}

/** A count from a bounded list: exact when complete, a lower bound when not. */
export function boundedCount(count: number, complete: boolean) {
  return complete ? `${count}` : `At least ${count}`;
}

/** The heading of a group on the Work queue. */
export function workGroupTitle(
  group: Pick<WorkGroup, 'title' | 'complete'> & {
    items: readonly unknown[];
  },
) {
  const count = boundedCount(group.items.length, group.complete);
  return `${group.title} (${group.complete ? count : count.toLowerCase()})`;
}

/**
 * Home shows one line for each kind of work, the most urgent kinds first. A
 * single item opens directly; several open the queue at that kind.
 */
export function summarizeWork(groups: readonly WorkGroup[]): HomeTask[] {
  const rank = (group: WorkGroup) =>
    urgencies.findIndex(({ id }) =>
      group.items.some((item) => item.urgency === id),
    );
  const waiting = groups
    .filter((group) => group.items.length)
    .sort((a, b) => rank(a) - rank(b));
  return waiting.flatMap((group): HomeTask[] => {
    const [first] = group.items;
    if (!first) return [];
    const overdue = group.items.filter(
      (item) => item.urgency === 'overdue',
    ).length;
    if (group.items.length === 1 && group.complete)
      return [
        overdue && !first.status
          ? { ...first, status: 'Overdue', tone: 'attention' as const }
          : first,
      ];
    return [
      {
        id: `group:${group.id}`,
        title: `${boundedCount(group.items.length, group.complete)} ${group.noun[group.items.length === 1 ? 0 : 1]}`,
        ...(overdue
          ? { status: `${overdue} overdue`, tone: 'attention' as const }
          : {}),
        actionLabel: 'Open Work queue',
        actionAllowed: true,
        href: `/work?type=${group.id}`,
      },
    ];
  });
}

/** Submitted work to grade, or graded work whose grade is not released. */
export function submissionTasks(
  classes: readonly {
    id: string;
    title: string;
    submissions: readonly ClassSubmission[];
  }[],
  need: 'grade' | 'release',
): WorkTask[] {
  return classes
    .flatMap((item) =>
      item.submissions
        .filter(
          (submission) =>
            submissionNeedsReview(submission, item.submissions) === need,
        )
        .map((submission) => ({ item, submission })),
    )
    .sort((a, b) =>
      (a.submission.submittedAt ?? '').localeCompare(
        b.submission.submittedAt ?? '',
      ),
    )
    .map(({ item, submission }) => ({
      id: `${need}:${submission.id}`,
      title: `${submission.assignmentTitle}: ${submission.givenName} ${submission.familyName}`,
      description: item.title,
      ...(submission.submittedAt
        ? {
            dueLabel: `Submitted ${formatDateTime(submission.submittedAt)}`,
            since: submission.submittedAt,
          }
        : {}),
      urgency: 'waiting' as const,
      actionLabel: need === 'grade' ? 'Grade' : 'Release grade',
      actionAllowed: true,
      href: `/teaching/classes/${item.id}?view=assignments&submission=${encodeURIComponent(submission.id)}`,
    }));
}

/** Ended sessions recent enough to check, newest first. */
export function endedSessions(
  sessions: readonly FacilitatedSession[],
  now: number,
): FacilitatedSession[] {
  return sessions
    .filter((item) => {
      const end = Date.parse(item.endsAt);
      return (
        item.state !== 'cancelled' &&
        end <= now &&
        end > now - attendanceDays * day
      );
    })
    .sort((a, b) => b.endsAt.localeCompare(a.endsAt));
}

/** Ended sessions with learners whose attendance can still be recorded. */
export function sessionAttendanceTasks(
  sessions: readonly {
    session: FacilitatedSession;
    participantIds: readonly string[];
    recordedIds: ReadonlySet<string>;
    recordable: boolean;
  }[],
  today: string,
): WorkTask[] {
  return sessions.flatMap(
    ({ session, participantIds, recordedIds, recordable }) => {
      const missing = participantIds.filter((id) => !recordedIds.has(id));
      if (!recordable || !missing.length) return [];
      return [
        {
          id: `session-attendance:${session.id}`,
          title: session.title,
          description: `Learners not recorded: ${missing.length} of ${participantIds.length}`,
          dueLabel: `Ended ${formatDateTime(session.endsAt)}`,
          urgency: dayUrgency(localDateKey(new Date(session.endsAt)), today),
          since: session.endsAt,
          actionLabel: 'Record attendance',
          actionAllowed: true,
          href: recordPath({ kind: 'session', occurrenceId: session.id }),
        },
      ];
    },
  );
}

/** Room duties assigned for today that are not over or released. */
export function roomDutyTasks(
  duties: readonly RoomDuty[],
  now: number,
  endOfDay: string,
): WorkTask[] {
  return duties
    .filter(
      (item) =>
        !item.releasedAt &&
        Date.parse(item.endsAt) > now &&
        Date.parse(item.startsAt) < Date.parse(endOfDay),
    )
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map((item) => ({
      id: `duty:${item.id}`,
      title: item.spaceName,
      dueLabel: `${formatDateTime(item.startsAt)} to ${formatDateTime(item.endsAt)}`,
      urgency: 'today' as const,
      since: item.startsAt,
      actionLabel: 'Open duty',
      actionAllowed: true,
      href: `/facilitation?duty=${encodeURIComponent(item.id)}`,
    }));
}

/** Applications a registrar still has to decide. */
export function awaitingReview(items: readonly RegistrarApplication[]) {
  return items.filter(
    (item) =>
      ['submitted', 'under_review'].includes(item.state) && !item.decision,
  );
}

export function applicationReviewTasks(
  items: readonly RegistrarApplication[],
): WorkTask[] {
  return awaitingReview(items).map((item) => ({
    id: `application:${item.applicationId}`,
    title: `${item.givenName} ${item.familyName}`,
    description: item.deploymentName,
    ...(item.submittedAt
      ? {
          dueLabel: `Received ${formatDateTime(item.submittedAt)}`,
          since: item.submittedAt,
        }
      : {}),
    urgency: 'waiting' as const,
    actionLabel: 'Review application',
    actionAllowed: true,
    href: `/enrollments?application=${encodeURIComponent(item.applicationId)}`,
  }));
}

export function absenceNoticeTasks(
  items: readonly AbsenceNotice[],
  today: string,
): WorkTask[] {
  return items
    .filter((item) => item.state === 'submitted')
    .map((item) => ({
      id: `absence-notice:${item.noticeId}`,
      title: item.learnerName,
      description: item.programName,
      dueLabel: `Absent ${formatDate(item.attendanceDate)}`,
      urgency: dayUrgency(item.attendanceDate, today),
      since: item.attendanceDate,
      actionLabel: 'Acknowledge',
      actionAllowed: true,
      href: `/attendance?notice=${encodeURIComponent(item.noticeId)}`,
    }));
}

export function excuseTasks(items: readonly Excuse[]): WorkTask[] {
  return items
    .filter((item) => item.decision === 'pending' && item.reviewable)
    .map((item) => ({
      id: `excuse:${item.requestId}`,
      title: item.learnerName,
      description: item.requestReason,
      dueLabel: `Absent ${formatDate(item.attendanceDate)}`,
      urgency: 'waiting' as const,
      since: item.attendanceDate,
      actionLabel: 'Review excuse',
      actionAllowed: true,
      href: `/attendance?excuse=${encodeURIComponent(item.requestId)}`,
    }));
}

const changeKinds: Record<string, string> = {
  add: 'Add',
  drop: 'Drop',
  withdraw: 'Withdraw from',
};

/** Class changes the registrar can decide; a pending guardian decides first. */
export function courseChangeTasks(items: readonly CourseChange[]): WorkTask[] {
  return items
    .filter((item) => item.state === 'open' && item.guardianState !== 'pending')
    .map((item) => ({
      id: `course-change:${item.id}`,
      title: `${item.givenName} ${item.familyName}`,
      description: `${changeKinds[item.kind] ?? item.kind} ${item.classTitle}`,
      ...(item.createdAt
        ? {
            dueLabel: `Requested ${formatDateTime(item.createdAt)}`,
            since: item.createdAt,
          }
        : {}),
      urgency: 'waiting' as const,
      actionLabel: 'Decide',
      actionAllowed: true,
      href: `${enrollmentQueuePath('course-changes')}&request=${encodeURIComponent(item.id)}`,
    }));
}

/** Tutoring people bought: a tutor, its times, or a held session to confirm. */
export function tutoringTasks(
  items: readonly TutoringPurchase[],
  now: number,
): WorkTask[] {
  return items.flatMap((item) => {
    const unplanned = item.sessionCount - item.sessions.length;
    const past = item.sessions.filter(
      (session) =>
        session.state === 'held' ||
        (session.state === 'planned' && Date.parse(session.endsAt) < now),
    ).length;
    const needs = [
      ...(past
        ? [past === 1 ? '1 session to confirm' : `${past} sessions to confirm`]
        : []),
      ...(!item.tutorId
        ? ['Needs a tutor']
        : unplanned
          ? [unplanned === 1 ? 'Needs 1 time' : `Needs ${unplanned} times`]
          : []),
    ];
    return needs.length
      ? [
          {
            id: `tutoring:${item.entitlementId}`,
            title: item.learnerName,
            description: `${item.title} · ${needs.join(' · ')}`,
            dueLabel: `Bought ${formatDateTime(item.boughtAt)}`,
            since: item.boughtAt,
            urgency: 'waiting' as const,
            actionLabel: 'Arrange',
            actionAllowed: true,
            href: `/work?tutoring=${encodeURIComponent(item.entitlementId)}`,
          },
        ]
      : [];
  });
}

/** Sessions the person gave as tutor and has not marked as held. */
export function tutorSessionTasks(
  items: readonly SessionITutor[],
  now: number,
): WorkTask[] {
  return items
    .filter((item) => item.state === 'planned' && Date.parse(item.endsAt) < now)
    .map((item) => ({
      id: `tutoring-session:${item.sessionId}`,
      title: item.learnerName,
      description: item.title,
      dueLabel: formatDateTime(item.startsAt),
      since: item.startsAt,
      urgency: 'waiting' as const,
      actionLabel: 'Mark as held',
      actionAllowed: true,
      href: recordPath({ kind: 'personal-event', eventId: item.eventId }),
    }));
}

/** Transfers to send; the records are due by the learner's last day. */
export function transferTasks(
  items: readonly RecordsTransfer[],
  today: string,
): WorkTask[] {
  return items
    .filter((item) => ['open', 'handoff'].includes(item.state))
    .map((item) => ({
      id: `transfer:${item.id}`,
      title: `${item.givenName} ${item.familyName}`,
      description: `To ${item.destinationName}`,
      ...(item.lastDay
        ? {
            dueLabel: `Last day ${formatDate(item.lastDay)}`,
            since: item.lastDay,
          }
        : {}),
      urgency: item.lastDay ? dayUrgency(item.lastDay, today) : 'waiting',
      ...(item.transcripts.length
        ? {}
        : { status: 'Needs a transcript', tone: 'attention' as const }),
      actionLabel: 'Open request',
      actionAllowed: true,
      href: `/registrar?learnerId=${encodeURIComponent(item.learnerId)}&request=${encodeURIComponent(item.id)}`,
    }));
}

/** Setup that is started and unfinished, or never started. */
export function siteSetupTasks(
  sites: readonly MySite[],
  organizationId: string | null | undefined,
): WorkTask[] {
  return sites
    .filter(
      (site) =>
        site.organizationId === organizationId &&
        (site.openLaunchId || !site.launchCompleted),
    )
    .map((site) => ({
      id: `site:${site.siteId}`,
      title: `${site.openLaunchId ? 'Continue' : 'Start'} setting up ${site.siteName}`,
      urgency: 'waiting' as const,
      actionLabel: 'Open site setup',
      actionAllowed: true,
      href: launchStudioHref(site),
    }));
}

/** Saved website changes that are not the published version. */
export function websiteTasks(
  sites: readonly { site: MySite; websites: readonly SiteWebsite[] }[],
): WorkTask[] {
  return sites.flatMap(({ site, websites }) =>
    websites
      .filter(
        (item) =>
          item.latestRevision !== null &&
          item.latestRevision !== item.publishedRevision,
      )
      .map((item) => ({
        id: `website:${item.id}`,
        title: item.name,
        description: site.siteName,
        status: item.publishedRevision === null ? 'Not published' : 'Changed',
        urgency: 'waiting' as const,
        actionLabel: 'Review website',
        actionAllowed: true,
        href: `${siteSettingsHref(site)}/website`,
      })),
  );
}

/** Students away today whose family the front desk has not reached. */
export function absenceCallTasks(items: readonly OfficeStudent[]): WorkTask[] {
  return items.map((item) => ({
    id: `absence-call:${item.enrollmentId}`,
    title: `${item.givenName} ${item.familyName}`,
    description: [
      item.gradeLevel ? `Grade ${item.gradeLevel}` : '',
      item.programName,
      item.contactAttempts ? `Calls made: ${item.contactAttempts}` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    status: officeStatus[item.status].label,
    urgency: 'today' as const,
    actionLabel: 'Call family',
    actionAllowed: true,
    href: `/attendance?student=${encodeURIComponent(item.enrollmentId)}`,
  }));
}

/** Finished sessions whose learning time nobody has confirmed. */
export function learningHoursTasks(
  sessions: readonly HoursSession[],
): WorkTask[] {
  return sessions.map((item) => ({
    id: `learning-hours:${item.occurrenceId}`,
    title: item.classTitle,
    description: `Learners to confirm: ${item.waiting}`,
    dueLabel: `Ended ${formatDateTime(item.endsAt)}`,
    urgency: 'waiting' as const,
    since: item.endsAt,
    actionLabel: 'Review hours',
    actionAllowed: true,
    href: `/learning-hours?session=${encodeURIComponent(item.occurrenceId)}`,
  }));
}

/** School days with learners whose official attendance is missing. */
export function attendanceGapTasks(
  items: readonly AttendanceDay[],
  today: string,
): WorkTask[] {
  return items
    .filter((item) => Number(item.unmarked) > 0)
    .sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate))
    .map((item) => ({
      id: `attendance-gap:${item.attendanceDate}`,
      title: formatDate(item.attendanceDate),
      description: `Learners not recorded: ${item.unmarked} of ${item.expected}`,
      urgency: dayUrgency(item.attendanceDate, today),
      since: item.attendanceDate,
      actionLabel: 'Open attendance',
      actionAllowed: true,
      href: `/attendance?date=${encodeURIComponent(item.attendanceDate)}`,
    }));
}
