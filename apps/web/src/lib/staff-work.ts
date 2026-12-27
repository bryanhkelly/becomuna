import { enrollmentQueuePath } from './enrollment-queues.js';
import type { paths } from '@becomuna/sdk';
import type { RegistrarApplication } from './admission-queries.js';
import { formatDateTime } from './format.js';
import type { HomeTask } from './home-tasks.js';
import {
  launchStudioHref,
  siteSettingsHref,
  type MySite,
} from './site-paths.js';
import { recordPath } from './record-routes.js';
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
export type AttendanceDay = Item<'/api/v1/daily-attendance/period-summary'>;

/** One kind of staff work: what is waiting, and whether that is all of it. */
export interface WorkGroup {
  id: string;
  title: string;
  /** How a count of these reads: one, then several. */
  noun: readonly [string, string];
  items: readonly HomeTask[];
  complete: boolean;
}

/** How far back a session's missing attendance is still shown. */
export const attendanceDays = 14;

const day = 86_400_000;

/** A count from a bounded list: exact when complete, a lower bound when not. */
export function boundedCount(count: number, complete: boolean) {
  return complete ? `${count}` : `At least ${count}`;
}

/** The heading of a group on the Work queue. */
export function workGroupTitle(
  group: Pick<WorkGroup, 'title' | 'items' | 'complete'>,
) {
  const count = boundedCount(group.items.length, group.complete);
  return `${group.title} (${group.complete ? count : count.toLowerCase()})`;
}

/** Home shows one line for each kind of work; a single item opens directly. */
export function summarizeWork(groups: readonly WorkGroup[]): HomeTask[] {
  return groups.flatMap((group) => {
    const [first] = group.items;
    if (!first) return [];
    if (group.items.length === 1 && group.complete) return [first];
    return [
      {
        id: `group:${group.id}`,
        title: `${boundedCount(group.items.length, group.complete)} ${group.noun[group.items.length === 1 ? 0 : 1]}`,
        actionLabel: 'Open Work queue',
        actionAllowed: true,
        href: '/work',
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
): HomeTask[] {
  return classes
    .flatMap((item) =>
      item.submissions
        .filter((submission) => submissionNeedsReview(submission) === need)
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
        ? { dueLabel: `Submitted ${formatDateTime(submission.submittedAt)}` }
        : {}),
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
): HomeTask[] {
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
): HomeTask[] {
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
      actionLabel: 'Open duty',
      actionAllowed: true,
      href: '/facilitation',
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
): HomeTask[] {
  return awaitingReview(items).map((item) => ({
    id: `application:${item.applicationId}`,
    title: `${item.givenName} ${item.familyName}`,
    description: item.deploymentName,
    ...(item.submittedAt
      ? { dueLabel: `Received ${formatDateTime(item.submittedAt)}` }
      : {}),
    actionLabel: 'Review application',
    actionAllowed: true,
    href: `/enrollments?application=${encodeURIComponent(item.applicationId)}`,
  }));
}

/** A learner's name, or plain words when the directory does not hold it. */
function learnerName(names: ReadonlyMap<string, string>, learnerId: string) {
  return names.get(learnerId) ?? 'A learner outside your directory';
}

export function absenceNoticeTasks(
  items: readonly AbsenceNotice[],
  names: ReadonlyMap<string, string>,
): HomeTask[] {
  return items
    .filter((item) => item.state === 'submitted')
    .map((item) => ({
      id: `absence-notice:${item.noticeId}`,
      title: learnerName(names, item.learnerId),
      description: item.programName,
      dueLabel: `Absent ${item.attendanceDate}`,
      actionLabel: 'Acknowledge',
      actionAllowed: true,
      href: '/attendance',
    }));
}

export function excuseTasks(
  items: readonly Excuse[],
  names: ReadonlyMap<string, string>,
): HomeTask[] {
  return items
    .filter((item) => item.decision === 'pending' && item.reviewable)
    .map((item) => ({
      id: `excuse:${item.requestId}`,
      title: learnerName(names, item.learnerId),
      description: item.requestReason,
      dueLabel: `Absent ${item.attendanceDate}`,
      actionLabel: 'Review excuse',
      actionAllowed: true,
      href: '/attendance',
    }));
}

const changeKinds: Record<string, string> = {
  add: 'Add',
  drop: 'Drop',
  withdraw: 'Withdraw from',
};

/** Class changes the registrar can decide; a pending guardian decides first. */
export function courseChangeTasks(items: readonly CourseChange[]): HomeTask[] {
  return items
    .filter((item) => item.state === 'open' && item.guardianState !== 'pending')
    .map((item) => ({
      id: `course-change:${item.id}`,
      title: `${item.givenName} ${item.familyName}`,
      description: `${changeKinds[item.kind] ?? item.kind} ${item.classTitle}`,
      ...(item.createdAt
        ? { dueLabel: `Requested ${formatDateTime(item.createdAt)}` }
        : {}),
      actionLabel: 'Decide',
      actionAllowed: true,
      href: enrollmentQueuePath('course-changes'),
    }));
}

export function transferTasks(items: readonly RecordsTransfer[]): HomeTask[] {
  return items
    .filter((item) => ['open', 'handoff'].includes(item.state))
    .map((item) => ({
      id: `transfer:${item.id}`,
      title: `${item.givenName} ${item.familyName}`,
      description: `To ${item.destinationName}`,
      ...(item.lastDay ? { dueLabel: `Last day ${item.lastDay}` } : {}),
      ...(item.transcripts.length
        ? {}
        : { status: 'Needs a transcript', tone: 'attention' as const }),
      actionLabel: 'Open request',
      actionAllowed: true,
      href: `/registrar?learnerId=${encodeURIComponent(item.learnerId)}`,
    }));
}

/** Setup that is started and unfinished, or never started. */
export function siteSetupTasks(
  sites: readonly MySite[],
  organizationId: string | null | undefined,
): HomeTask[] {
  return sites
    .filter(
      (site) =>
        site.organizationId === organizationId &&
        (site.openLaunchId || !site.launchCompleted),
    )
    .map((site) => ({
      id: `site:${site.siteId}`,
      title: `${site.openLaunchId ? 'Continue' : 'Start'} setting up ${site.siteName}`,
      actionLabel: 'Open site setup',
      actionAllowed: true,
      href: launchStudioHref(site),
    }));
}

/** Saved website changes that are not the published version. */
export function websiteTasks(
  sites: readonly { site: MySite; websites: readonly SiteWebsite[] }[],
): HomeTask[] {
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
        actionLabel: 'Review website',
        actionAllowed: true,
        href: `${siteSettingsHref(site)}/website`,
      })),
  );
}

/** School days with learners whose official attendance is missing. */
export function attendanceGapTasks(
  items: readonly AttendanceDay[],
): HomeTask[] {
  return items
    .filter((item) => Number(item.unmarked) > 0)
    .sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate))
    .map((item) => ({
      id: `attendance-gap:${item.attendanceDate}`,
      title: item.attendanceDate,
      description: `Learners not recorded: ${item.unmarked} of ${item.expected}`,
      actionLabel: 'Open attendance',
      actionAllowed: true,
      href: '/attendance',
    }));
}
