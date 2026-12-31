import { unwrap } from './api.js';
import { useOptionalSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** The lessons of a course version, with what its teachers read. */
export function useLessonContent(courseVersionId: string | null | undefined) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    Boolean(courseVersionId),
    `${scopeKey}:lesson-content:${courseVersionId ?? ''}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/curriculum/versions/{courseVersionId}/lessons',
          {
            headers,
            signal,
            params: { path: { courseVersionId: courseVersionId ?? '' } },
          },
        ),
      ),
  );
}
export type LessonContent = NonNullable<
  ReturnType<typeof useLessonContent>['data']
>;
export type Lesson = LessonContent['items'][number];

export function useClassCurriculum(classId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    true,
    `${scopeKey}:class-curriculum:${classId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/curriculum', {
          headers,
          signal,
          params: { path: { classId } },
        }),
      ),
  );
}
