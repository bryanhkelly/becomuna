import type { CurriculumActivity } from './learner-data.js';

export function nextIncompleteActivity(
  activities: readonly CurriculumActivity[],
): CurriculumActivity | undefined {
  return activities.find((activity) => activity.completedAt === null);
}

export function releasedGradeValue(points: string | null): string {
  return points === null ? 'No released grade' : points;
}
