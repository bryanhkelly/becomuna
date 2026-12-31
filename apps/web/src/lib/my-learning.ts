import { lessonPlace } from './lesson-place.js';
import type { paths } from '@becomuna/sdk';
import type { StatusTone } from '@becomuna/brentwood';
import { timeThere } from './calendar-span.js';
import { dayOf, today } from './calendar-time.js';
import { formatDate, formatDateTime } from './format.js';
import { recordPath } from './record-routes.js';

export type MyLearning =
  paths['/api/v1/me/learning']['get']['responses'][200]['content']['application/json'];
export type MyLearningClass = MyLearning['classes'][number];
export type LearningWork = MyLearning['work'][number];

/** What a learner opens to go on in one class. */
export interface NextStep {
  /** What opens: the title of the activity, assignment or assessment. */
  title: string;
  /** Why this one: where they stopped, what follows, or where they start. */
  label: string;
  place: string;
  href: string;
}

const classHref = (classId: string) => `/learning/classes/${classId}`;

export const workHref = (
  item: Pick<LearningWork, 'kind' | 'id' | 'classId'>,
) =>
  item.kind === 'assignment'
    ? recordPath({
        kind: 'assignment',
        classId: item.classId,
        assignmentId: item.id,
      })
    : recordPath({
        kind: 'assessment',
        classId: item.classId,
        administrationId: item.id,
      });

/** When the learner last opened something in a class, or undefined. */
export function lastOpened(item: MyLearningClass): string | undefined {
  const times = [
    item.lastActivity?.at,
    item.lastAssignment?.at,
    item.lastAssessment?.at,
  ].filter((at) => at !== undefined);
  return times.sort().at(-1);
}

function activityStep(item: MyLearningClass): NextStep | undefined {
  const next = item.nextActivity;
  if (!next) return undefined;
  return {
    title: next.title,
    label:
      item.lastActivity?.activityId === next.activityId
        ? 'Where you stopped'
        : item.completedActivityCount || item.lastActivity
          ? 'Up next'
          : 'Start here',
    place: lessonPlace(next),
    href: `${classHref(item.classId)}?view=curriculum&activity=${next.activityId}`,
  };
}

/**
 * Where a learner goes on in a class: the assignment or quiz they had open if
 * that was the last thing they did and it still has to be handed in, then the
 * lesson, then work that waits for them. Undefined when nothing can be opened now.
 */
export function nextStep(
  item: MyLearningClass,
  work: readonly LearningWork[],
): NextStep | undefined {
  if (item.state !== 'active') return undefined;
  const last = item.lastAssignment;
  const assignment: NextStep | undefined = last?.open
    ? {
        title: last.title,
        label: 'Where you stopped',
        place: 'Assignment',
        href: workHref({
          kind: 'assignment',
          id: last.assignmentId,
          classId: item.classId,
        }),
      }
    : undefined;
  const quiz = item.lastAssessment;
  const assessment: NextStep | undefined = quiz
    ? {
        title: quiz.title,
        label: 'Where you stopped',
        place: 'Assessment',
        href: workHref({
          kind: 'assessment',
          id: quiz.administrationId,
          classId: item.classId,
        }),
      }
    : undefined;
  const latest = lastOpened(item);
  if (assessment && quiz?.at === latest) return assessment;
  if (assignment && last?.at === latest) return assignment;
  const lesson = activityStep(item) ?? assessment ?? assignment;
  if (lesson) return lesson;
  const waiting = work.find((entry) => entry.classId === item.classId);
  return waiting
    ? {
        title: waiting.title,
        label: 'Waiting for you',
        place: waiting.kind === 'assignment' ? 'Assignment' : 'Assessment',
        href: workHref(waiting),
      }
    : undefined;
}

/**
 * The class to go on with: the one opened last, or the first that has something
 * to open when nothing was opened yet.
 */
export function classToResume(
  summary: Pick<MyLearning, 'classes' | 'work'>,
): MyLearningClass | undefined {
  return summary.classes
    .filter((item) => nextStep(item, summary.work))
    .sort((a, b) => (lastOpened(b) ?? '').localeCompare(lastOpened(a) ?? ''))
    .at(0);
}

/**
 * The first thing that cannot wait: overdue, sent back, or due before the day
 * is over. Work arrives overdue first, then the soonest.
 */
export function cannotWait(
  { work }: Pick<MyLearning, 'work'>,
  now = new Date(),
): LearningWork | undefined {
  return work.find(
    (item) =>
      item.overdue ||
      item.need === 'returned' ||
      item.need === 'reopened' ||
      (item.dueAt !== null && dayOf(item.dueAt) <= today(undefined, now)),
  );
}

const needs: Partial<Record<LearningWork['need'], string>> = {
  started: 'Started',
  past_due: 'Late',
  missing: 'Overdue',
  returned: 'Returned to you',
  reopened: 'Open again',
};

export function workStatus(
  item: Pick<LearningWork, 'need' | 'overdue'>,
): { label: string; tone: StatusTone } | undefined {
  const label = needs[item.need] ?? (item.overdue ? 'Overdue' : undefined);
  return label
    ? { label, tone: item.need === 'started' ? 'info' : 'attention' }
    : undefined;
}

/** "Due Jan 20, 5:00 PM", with the class's own clock when it differs. */
export function dueLine(
  item: Pick<LearningWork, 'dueAt' | 'timezone' | 'overdue'>,
): string {
  if (!item.dueAt) return 'No due date';
  const there = timeThere(item.dueAt, item.dueAt, item.timezone);
  return `${item.overdue ? 'Was due' : 'Due'} ${formatDateTime(item.dueAt)}${there ? ` (${there})` : ''}`;
}

/** The days a class runs, counted where the class is. */
export function classDates(
  item: Pick<MyLearningClass, 'startsAt' | 'endsAt' | 'timezone'>,
): string {
  const zone = { timeZone: item.timezone };
  if (!item.startsAt) return 'Dates not set';
  return item.endsAt
    ? `${formatDate(item.startsAt, zone)} to ${formatDate(item.endsAt, zone)}`
    : `From ${formatDate(item.startsAt, zone)}`;
}

/** "1 hour 30 minutes" of learning time that a school confirmed. */
export function learningTime(minutes: number): string {
  const whole = Math.round(minutes);
  const hours = Math.floor(whole / 60);
  const rest = whole % 60;
  const unit = (count: number, name: string) =>
    `${count} ${name}${count === 1 ? '' : 's'}`;
  return [
    hours ? unit(hours, 'hour') : '',
    rest || !hours ? unit(rest, 'minute') : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** Says that a list is cut short, or undefined when all of it is shown. */
export function shownOf(shown: number, total: number): string | undefined {
  return shown < total ? `The first ${shown} of ${total}.` : undefined;
}
