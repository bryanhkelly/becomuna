import type { DashboardTask, ScheduleEntry } from '@becomuna/brentwood';
import type { MyAdmissionApplication } from './admission-queries.js';
import { calendarEntryPath } from './calendar-navigation.js';
import { dailyAgenda, localDayRange } from './daily-agenda.js';
import { formatDateTime } from './format.js';
import type { Submission } from './learner-data.js';
import { recordPath } from './record-routes.js';
import { localDateKey } from './school-operations.js';
import { assignmentNeedsSubmission } from './work-queues.js';

/** One thing that needs the person, and where they do it. */
export type HomeTask = DashboardTask & { href: string };

interface Read {
  loading: boolean;
  error: unknown;
  data: unknown;
}

/** Whether any list behind Home is still loading or could not be read. */
export function homeReads(reads: readonly Read[]) {
  return {
    loading: reads.some((read) => read.loading && read.data === undefined),
    failed: reads.some((read) => read.error != null),
  };
}

/** Whole local days around today, as a half-open range. */
export function localDaysRange(now: Date, before: number, after: number) {
  const day = (offset: number) =>
    localDayRange(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset),
    );
  return { startsAt: day(-before).startsAt, endsAt: day(after).endsAt };
}

type CalendarItem = {
  id: string;
  source: string;
  title: string;
  startsAt: string;
  endsAt: string;
};

/** Calendar items as schedule entries, in time order, that open the calendar. */
export function scheduleEntries(
  items: readonly CalendarItem[],
  range: { startsAt: string; endsAt: string },
): ScheduleEntry[] {
  return dailyAgenda(items, range).map((item) => ({
    id: `${item.source}:${item.id}`,
    date: localDateKey(new Date(item.startsAt)),
    title: item.title,
    timeLabel: `${formatDateTime(item.startsAt)} – ${formatDateTime(item.endsAt)}`,
    recordHref: calendarEntryPath(`${item.source}:${item.id}`),
  }));
}

/** What an application needs from the applicant or guardian, if anything. */
export function applicationTasks(
  items: readonly MyAdmissionApplication[],
  family: boolean,
): HomeTask[] {
  return items
    .filter((item) => item.isSelf !== family)
    .flatMap((item) => {
      const title =
        item.openInformationRequests > 0
          ? 'The registrar needs more information'
          : item.offerState === 'pending'
            ? 'Reply to an offer'
            : item.state === 'draft'
              ? 'Finish an application'
              : undefined;
      if (!title) return [];
      return [
        {
          id: `application:${item.applicationId}`,
          title,
          description: family
            ? `${item.givenName} ${item.familyName} · ${item.deploymentName}`
            : item.deploymentName,
          actionLabel: 'Open application',
          actionAllowed: true,
          href: `${recordPath({ kind: 'offering', deploymentId: item.deploymentId })}?personId=${encodeURIComponent(item.personId)}`,
        },
      ];
    });
}

type DueItem = {
  id: string;
  /** The assignment's class. */
  sourceId: string | null;
  title: string;
  startsAt: string;
};

/**
 * Due assignments the learner has not submitted. A past assignment appears
 * only when a complete submission history confirms it was never submitted.
 */
export function assignmentTasks(
  due: readonly DueItem[],
  submissions: ReadonlyMap<
    string,
    { items: readonly Submission[]; complete: boolean }
  >,
  now: number,
): HomeTask[] {
  return [...due]
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .flatMap((item) => {
      if (!item.sourceId) return [];
      const history = submissions.get(item.sourceId);
      const needed = assignmentNeedsSubmission(
        item.id,
        history?.items ?? [],
        history?.complete === true,
      );
      const overdue = Date.parse(item.startsAt) < now;
      if (needed === false || (overdue && needed !== true)) return [];
      return [
        {
          id: `assignment:${item.id}`,
          title: item.title,
          description: `Due ${formatDateTime(item.startsAt)}`,
          ...(overdue
            ? { status: 'Overdue', tone: 'attention' as const }
            : needed === undefined
              ? { status: 'Submission not confirmed' }
              : {}),
          actionLabel: 'Open assignment',
          actionAllowed: true,
          href: recordPath({
            kind: 'assignment',
            classId: item.sourceId,
            assignmentId: item.id,
          }),
        },
      ];
    });
}
