import type { CurriculumActivity } from './learner-data.js';

export function nextIncompleteActivity(
  activities: readonly CurriculumActivity[],
): CurriculumActivity | undefined {
  return activities.find((activity) => activity.completedAt === null);
}

/**
 * Activities in lesson and activity order, with units as the API lists them.
 * Needed until migration 0276 makes the API list them in course order.
 */
export function inLessonOrder(
  activities: readonly CurriculumActivity[],
): CurriculumActivity[] {
  const units = [...new Set(activities.map((activity) => activity.unitId))];
  return [...activities].sort(
    (a, b) =>
      units.indexOf(a.unitId) - units.indexOf(b.unitId) ||
      a.lessonPosition - b.lessonPosition ||
      a.activityPosition - b.activityPosition,
  );
}

/** A deep link may select only an activity returned in the authorized read. */
export function selectCurriculumActivity(
  activities: readonly CurriculumActivity[],
  requestedId: string | null,
): CurriculumActivity | undefined {
  if (requestedId !== null) {
    return activities.find((activity) => activity.activityId === requestedId);
  }
  return nextIncompleteActivity(activities) ?? activities[0];
}

/** A released result in words: the score, or why there is none. */
export function releasedGradeValue(
  points: string | null,
  disposition?: string,
): string {
  if (points !== null) return points;
  if (disposition === 'excused') return 'Excused';
  if (disposition === 'missing') return 'Missing';
  return 'No score';
}
