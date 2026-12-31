import {
  invalidateSdkQuery,
  invalidateSdkResource,
  scopedResourceKey,
} from './query.js';

// The gradebook and period grades of a class are tabs of one page. Each stays
// loaded while the other is open, so a change in one has to refresh the other.

export const classGradesKey = (scope: string, classId: string) =>
  `${scope}:current-grades:${classId}`;
export const gradebookItemsKey = (scope: string, classId: string) =>
  `${scope}:gradebook-items:${classId}`;
export const classResultsKey = (scope: string, classId: string) =>
  `${scope}:class-assessment-results:${classId}`;
export const classRubricsKey = (scope: string, classId: string) =>
  `${scope}:class-rubrics:${classId}`;
export const itemRubricScoresKey = (
  scope: string,
  classId: string,
  itemId: string,
) => `${scope}:rubric-scores:${classId}:${itemId}`;
export const gradePreviewKey = (
  scope: string,
  classId: string,
  checkpointId: string,
) => scopedResourceKey(scope, 'teacher-grade-preview', [classId, checkpointId]);

/** After a change to how a class is graded, or to its final grades. */
export async function refreshClassGradebook(
  scope: string,
  classId: string,
): Promise<void> {
  await Promise.all([
    invalidateSdkQuery(classGradesKey(scope, classId)),
    invalidateSdkQuery(gradebookItemsKey(scope, classId)),
  ]);
}

/** After a change to work, scores or grading rules. */
export const refreshGradePreviews = (scope: string, classId: string) =>
  invalidateSdkResource(scope, 'teacher-grade-preview', [classId]);

export const removedWorkKey = (scope: string, classId: string) =>
  `${scope}:removed-work:${classId}`;
export const staffAssignmentsKey = (scope: string, classId: string) =>
  `${scope}:staff-class:${classId}:assignments`;
export const staffSubmissionsKey = (scope: string, classId: string) =>
  `${scope}:staff-class:${classId}:submissions`;
export const staffGradebookKey = (scope: string, classId: string) =>
  `${scope}:staff-class:${classId}:gradebook`;
export const outstandingWorkKey = (scope: string, classId: string) =>
  `${scope}:staff-class:${classId}:outstanding-work`;

/** After published work was corrected, removed, put back or given to someone. */
export async function refreshClassWork(
  scope: string,
  classId: string,
): Promise<void> {
  await Promise.all([
    refreshClassGradebook(scope, classId),
    refreshGradePreviews(scope, classId),
    ...[
      classRubricsKey,
      removedWorkKey,
      staffAssignmentsKey,
      staffSubmissionsKey,
      staffGradebookKey,
      outstandingWorkKey,
    ].map((key) => invalidateSdkQuery(key(scope, classId))),
  ]);
}
