import type {
  MyLearningClass as LearningCard,
  MyLearningNextTask,
} from '@becomuna/brentwood/pages';
import { formatDate, formatDateTimeRange } from './format.js';
import type { Collection, LearningClass } from './learner-data.js';
import {
  cannotWait,
  classDates,
  classToResume,
  dueLine,
  nextStep,
  workHref,
  workStatus,
  type MyLearning,
} from './my-learning.js';
import { deliveryLabels } from './program-detail.js';

type Category = 'active' | 'completed' | 'other';
type Tone = 'neutral' | 'info' | 'success' | 'attention';

export type MyLearningRow = Pick<
  LearningCard,
  | 'description'
  | 'organization'
  | 'next'
  | 'resumeHref'
  | 'progress'
  | 'scheduledDate'
> & {
  id: string;
  title: string;
  dates: string;
  delivery: string;
  status: { label: string; tone: Tone; category: Category };
  openAllowed: true;
  href: string;
};

function status(state: string | undefined): MyLearningRow['status'] {
  switch (state) {
    case 'active':
      return { label: 'In progress', tone: 'info', category: 'active' };
    case 'completed':
      return { label: 'Completed', tone: 'success', category: 'completed' };
    case 'pending':
      return { label: 'Pending', tone: 'attention', category: 'other' };
    case 'withdrawn':
      return { label: 'Withdrawn', tone: 'neutral', category: 'other' };
    case 'transferred':
      return { label: 'Transferred', tone: 'neutral', category: 'other' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'neutral', category: 'other' };
    default:
      return {
        label: 'Enrollment status unavailable',
        tone: 'neutral',
        category: 'other',
      };
  }
}

const delivery = (mode: string) => deliveryLabels[mode] ?? mode;

/** A learner's classes at every school, with where each one goes on. */
export function projectMyLearning(
  summary: Pick<MyLearning, 'classes' | 'work'>,
): MyLearningRow[] {
  return summary.classes.map((item) => {
    const next = nextStep(item, summary.work);
    const session = item.nextSession;
    return {
      id: item.classId,
      title: item.title,
      description: item.programTitle,
      organization: item.organizationName,
      dates: classDates(item),
      delivery: delivery(item.deliveryMode),
      status: status(item.state),
      openAllowed: true,
      href: '/learning/classes/' + encodeURIComponent(item.classId),
      ...(next ? { next: next.title, resumeHref: next.href } : {}),
      // A school can finish a class without every activity, so a finished one
      // does not show what was left.
      ...(item.activityCount && item.state !== 'completed'
        ? {
            progress: {
              value: item.completedActivityCount,
              max: item.activityCount,
              description: `${item.completedActivityCount} of ${item.activityCount} ${item.activityCount === 1 ? 'activity' : 'activities'} completed`,
            },
          }
        : {}),
      ...(session
        ? {
            scheduledDate: `Meets ${formatDateTimeRange(session.startsAt, session.endsAt)}`,
          }
        : {}),
    };
  });
}

/** The one thing to press to go on, or undefined when nothing waits. */
export function resumeCard(summary: Pick<MyLearning, 'classes' | 'work'>) {
  const item = classToResume(summary);
  const next = item && nextStep(item, summary.work);
  const row = item && projectMyLearning({ ...summary, classes: [item] }).at(0);
  if (!next || !row) return undefined;
  // The next date is said here because the page lists work further down.
  const due = summary.work.find((entry) => entry.dueAt && !entry.overdue);
  return {
    ...row,
    next: next.title,
    activityLabel: next.label,
    activityDescription: next.place,
    ...(due
      ? { activityMeta: `Next due: ${due.title}. ${dueLine(due)}.` }
      : {}),
    ...(next.label === 'Start here' ? { resumeLabel: 'Start learning' } : {}),
  };
}

/**
 * The one thing that cannot wait, with where it is done, unless the page
 * already offers to go on with exactly that.
 */
export function nextTask(
  summary: Pick<MyLearning, 'work' | 'totals'>,
  resumeHref: string | undefined,
  now = new Date(),
): MyLearningNextTask | undefined {
  const first = cannotWait(summary, now);
  if (!first) return undefined;
  const { overdue } = summary.totals;
  const href = workHref(first);
  if (!overdue && href === resumeHref) return undefined;
  const status = first.need === 'started' ? undefined : workStatus(first);
  return {
    title: first.title,
    detail: [
      first.kind === 'assignment' ? 'Assignment' : 'Quiz or test',
      first.classTitle,
      dueLine(first),
      overdue > 1 ? `First of ${overdue} overdue` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    status:
      status ??
      (first.overdue
        ? { label: 'Overdue', tone: 'attention' }
        : { label: 'Due today', tone: 'attention' }),
    action: {
      label:
        first.need === 'started'
          ? 'Continue'
          : first.kind === 'assignment'
            ? 'Open assignment'
            : 'Open quiz',
      href,
    },
  };
}

/** Classes someone acting for another person may open. Whose enrollment each
 * one is, and how it ended, is not theirs to read here. */
export function projectLearningClasses(
  classes: Collection<LearningClass>,
): Collection<MyLearningRow> {
  return {
    complete: classes.complete,
    items: classes.items.map((item) => {
      // A class's first and last days are days at its school.
      const zone = item.timezone ? { timeZone: item.timezone } : {};
      return {
        id: item.id,
        title: item.title,
        dates: [
          formatDate(item.startsAt, zone),
          item.endsAt ? formatDate(item.endsAt, zone) : '',
        ]
          .filter(Boolean)
          .join(' to '),
        delivery: delivery(item.deliveryMode),
        status: status(undefined),
        openAllowed: true,
        href: '/learning/classes/' + encodeURIComponent(item.id),
      };
    }),
  };
}
