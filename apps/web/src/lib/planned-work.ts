import type { paths } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { gradeNumber } from './grading.js';
import { useOptionalSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

const classPath = '/api/v1/classes/{classId}/planned-work';
const coursePath = '/api/v1/curriculum/versions/{courseVersionId}/planned-work';

export type ClassPlannedWork =
  paths[typeof classPath]['get']['responses'][200]['content']['application/json'];
export type CoursePlannedWork =
  paths[typeof coursePath]['get']['responses'][200]['content']['application/json'];
type Grading = ClassPlannedWork['grading'];

export const classPlannedWorkKey = (scope: string, classId: string) =>
  `${scope}:class-planned-work:${classId}`;

/** The work the class's course plans, for its teachers and its office. */
export function useClassPlannedWork(classId: string, enabled = true) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    enabled,
    classPlannedWorkKey(scopeKey, classId),
    async (signal) =>
      unwrap(
        await client.GET(classPath, {
          headers,
          signal,
          params: { path: { classId } },
        }),
      ),
  );
}

/** The work a course version plans, with its answers, for its authors. */
export function useCoursePlannedWork(courseVersionId: string, enabled = true) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    enabled,
    `${scopeKey}:course-planned-work:${courseVersionId}`,
    async (signal) =>
      unwrap(
        await client.GET(coursePath, {
          headers,
          signal,
          params: { path: { courseVersionId } },
        }),
      ),
  );
}

/** Points, grading category and rubric or questions, in one line. */
export function plannedWorkText(
  work: {
    points: string;
    gradeCategory: string | null;
    rubric?: readonly unknown[];
    questionCount?: number;
    purpose?: 'assessed' | 'formative';
  },
  grading: Grading,
): string {
  // Work without its own category joins the one that takes its kind.
  const kind = work.questionCount === undefined ? 'assignment' : 'assessment';
  const category =
    work.purpose === 'formative'
      ? undefined
      : grading?.settings.categories.find(({ key, kinds }) =>
          work.gradeCategory === null
            ? kinds.includes(kind)
            : key === work.gradeCategory,
        );
  const count = (amount: number, one: string, many: string) =>
    `${amount} ${amount === 1 ? one : many}`;
  return [
    count(Number(gradeNumber(work.points)), 'point', 'points'),
    work.purpose === 'formative' ? 'Practice, not graded' : '',
    category?.name ?? '',
    work.questionCount
      ? count(work.questionCount, 'question', 'questions')
      : '',
    work.rubric?.length
      ? `Rubric: ${count(work.rubric.length, 'criterion', 'criteria')}`
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
}
