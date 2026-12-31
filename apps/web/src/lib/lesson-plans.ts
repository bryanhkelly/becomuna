import { iterateCollection, type paths } from '@becomuna/sdk';
import { unwrap } from './api.js';
import type { Lesson } from './lesson-content.js';
import { useOptionalSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

export type LessonPlan =
  paths['/api/v1/classes/{classId}/lesson-plans']['get']['responses'][200]['content']['application/json']['items'][number];
export type SessionPlan =
  paths['/api/v1/classes/{classId}/session-plans']['get']['responses'][200]['content']['application/json']['items'][number];
export type LessonPlanText = Pick<
  LessonPlan,
  | 'title'
  | 'minutes'
  | 'goals'
  | 'steps'
  | 'materials'
  | 'support'
  | 'stretch'
  | 'shared'
>;

/** The parts of a plan in the order a teacher reads them. */
export const planParts = [
  ['goals', 'What learners will be able to do'],
  ['steps', 'What happens, step by step'],
  ['materials', 'What to bring and prepare'],
  ['support', 'For learners who need more help'],
  ['stretch', 'For learners who are ready for more'],
] as const;

/** Lesson plans a teacher can use in a class, with the sessions of the class. */
export function useLessonPlans(classId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  const options = (signal: AbortSignal, cursor: string | null) => ({
    headers,
    signal,
    params: {
      path: { classId },
      query: { limit: 50, ...(cursor ? { cursor } : {}) },
    },
  });
  const plans = useOptionalSdkQuery(
    true,
    `${scopeKey}:lesson-plans:${classId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/classes/{classId}/lesson-plans',
              options(signal, cursor),
            ),
          ),
        { maxPages: 6, signal },
      ),
  );
  const sessions = useOptionalSdkQuery(
    true,
    `${scopeKey}:session-plans:${classId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/classes/{classId}/session-plans',
              options(signal, cursor),
            ),
          ),
        { maxPages: 6, signal },
      ),
  );
  return { plans, sessions };
}

/** Sessions still to teach, soonest first, and those already taught, latest first. */
export function teachingOrder(sessions: readonly SessionPlan[], now: number) {
  const inOrder = [...sessions].sort((a, b) =>
    a.startsAt.localeCompare(b.startsAt),
  );
  const held = (item: SessionPlan) => item.state !== 'cancelled';
  return {
    next: inOrder.filter(
      (item) => held(item) && Date.parse(item.endsAt) >= now,
    ),
    past: inOrder
      .filter((item) => held(item) && Date.parse(item.endsAt) < now)
      .reverse(),
  };
}

/** A first draft from a lesson of the curriculum the class uses. */
export function planFromLesson(
  lesson: Pick<Lesson, 'title' | 'objectives' | 'activities' | 'teacherGuide'>,
): Pick<LessonPlanText, 'title' | 'goals' | 'steps'> {
  const activities = lesson.activities.map((item) => `- ${item.title}`);
  return {
    title: lesson.title,
    goals: lesson.objectives.map((item) => `- ${item}`).join('\n'),
    steps: [activities.join('\n'), lesson.teacherGuide ?? '']
      .filter(Boolean)
      .join('\n\n'),
  };
}
