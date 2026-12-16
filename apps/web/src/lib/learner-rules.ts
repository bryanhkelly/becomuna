import type { CurriculumActivity } from './learner-data.js';

export function nextIncompleteActivity(
  activities: readonly CurriculumActivity[],
): CurriculumActivity | undefined {
  return activities.find((activity) => activity.completedAt === null);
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

export function releasedGradeValue(points: string | null): string {
  return points === null ? 'No released grade' : points;
}
