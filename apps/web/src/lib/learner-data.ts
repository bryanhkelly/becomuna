import { iterateCollection, type paths } from '@becomuna/sdk';
import { unwrap, unwrapOptional, type ApiContextValue } from './api.js';
import { apiHeaders, createApi } from './api.js';
import { inLessonOrder } from './learner-rules.js';

export type Workspace =
  paths['/api/v1/workspaces/me']['get']['responses'][200]['content']['application/json'];
export type DashboardHighlight =
  paths['/api/v1/dashboard-highlights']['get']['responses'][200]['content']['application/json']['items'][number];
export type LearningClass =
  paths['/api/v1/learning-classes']['get']['responses'][200]['content']['application/json']['items'][number];
export type PersonalClassPlacement =
  paths['/api/v1/me/participation']['get']['responses'][200]['content']['application/json']['items'][number];
export type DeploymentSummary =
  paths['/api/v1/deployments']['get']['responses'][200]['content']['application/json']['items'][number];
export type DeploymentDetail =
  paths['/api/v1/deployments/{deploymentId}']['get']['responses'][200]['content']['application/json'];
export type Registration =
  paths['/api/v1/classes/{classId}/registration']['get']['responses'][200]['content']['application/json'];
export type Curriculum =
  paths['/api/v1/classes/{classId}/curriculum']['get']['responses'][200]['content']['application/json'];
export type CurriculumActivity =
  paths['/api/v1/classes/{classId}/curriculum/activities']['get']['responses'][200]['content']['application/json']['items'][number];
export type LearningProgress =
  paths['/api/v1/classes/{classId}/learning-progress']['get']['responses'][200]['content']['application/json'];
export type ScheduleSession =
  paths['/api/v1/classes/{classId}/schedule']['get']['responses'][200]['content']['application/json']['items'][number];
export type PrivateNote =
  paths['/api/v1/classes/{classId}/lesson-notes']['get']['responses'][200]['content']['application/json']['items'][number];
export type Assignment =
  paths['/api/v1/classes/{classId}/assignments']['get']['responses'][200]['content']['application/json']['items'][number];
export type Submission =
  paths['/api/v1/classes/{classId}/my-submissions']['get']['responses'][200]['content']['application/json']['items'][number];
export type GradebookItem =
  paths['/api/v1/learners/{learnerId}/classes/{classId}/gradebook']['get']['responses'][200]['content']['application/json']['items'][number];
export type InstructionalTrack =
  paths['/api/v1/classes/{classId}/instructional-tracks']['get']['responses'][200]['content']['application/json']['items'][number];

export interface Collection<T> {
  items: T[];
  complete: boolean;
}

interface ReadContext {
  api: ApiContextValue;
  client: ReturnType<typeof createApi>;
}

function requestOptions(context: ReadContext, signal?: AbortSignal) {
  return {
    ...(signal ? { signal } : {}),
    params: { header: apiHeaders(context.api) },
  };
}

export async function loadDashboard(
  context: ReadContext,
  signal?: AbortSignal,
) {
  const options = requestOptions(context, signal);
  const [workspace, highlights, classes] = await Promise.all([
    context.client.GET('/api/v1/workspaces/me', options),
    context.client.GET('/api/v1/dashboard-highlights', options),
    collectLearningClasses(context, signal),
  ]);
  return {
    workspace: unwrap(workspace),
    highlights: unwrap(highlights).items,
    classes,
  };
}

export async function collectLearningClasses(
  context: ReadContext,
  signal?: AbortSignal,
): Promise<Collection<LearningClass>> {
  const result = await iterateCollection<LearningClass>(
    async (cursor) => {
      const response = await context.client.GET('/api/v1/learning-classes', {
        ...(signal ? { signal } : {}),
        params: {
          header: apiHeaders(context.api),
          query: { limit: 50, ...(cursor ? { cursor } : {}) },
        },
      });
      return unwrap(response);
    },
    { maxPages: 4, ...(signal ? { signal } : {}) },
  );
  return { items: result.items, complete: result.complete };
}

/** Personal history is self-authorized by the API, not a tenant directory.
 * Callers must keep its rows separate from scoped institutional resources.
 */
export async function collectPersonalClassPlacements(
  context: ReadContext,
  signal?: AbortSignal,
): Promise<Collection<PersonalClassPlacement>> {
  const result = await iterateCollection<PersonalClassPlacement>(
    async (cursor) => {
      const response = await context.client.GET('/api/v1/me/participation', {
        ...(signal ? { signal } : {}),
        params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
      });
      return unwrap(response);
    },
    { maxPages: 4, ...(signal ? { signal } : {}) },
  );
  return { items: result.items, complete: result.complete };
}

export async function loadDeployments(
  context: ReadContext,
  signal?: AbortSignal,
): Promise<Collection<DeploymentSummary>> {
  const result = await iterateCollection<DeploymentSummary>(
    async (cursor) => {
      const response = await context.client.GET('/api/v1/deployments', {
        ...(signal ? { signal } : {}),
        params: {
          header: apiHeaders(context.api),
          query: { limit: 50, ...(cursor ? { cursor } : {}) },
        },
      });
      return unwrap(response);
    },
    { maxPages: 4, ...(signal ? { signal } : {}) },
  );
  return { items: result.items, complete: result.complete };
}

export function loadDeployment(
  context: ReadContext,
  deploymentId: string,
  signal?: AbortSignal,
): Promise<DeploymentDetail> {
  return context.client
    .GET('/api/v1/deployments/{deploymentId}', {
      ...(signal ? { signal } : {}),
      params: {
        header: apiHeaders(context.api),
        path: { deploymentId },
      },
    })
    .then(unwrap);
}

export function loadRegistration(
  context: ReadContext,
  classId: string,
  signal?: AbortSignal,
): Promise<Registration> {
  return context.client
    .GET('/api/v1/classes/{classId}/registration', {
      ...(signal ? { signal } : {}),
      params: {
        header: apiHeaders(context.api),
        path: { classId },
      },
    })
    .then(unwrap);
}

export async function loadClassLearningProgress(
  context: ReadContext,
  classId: string,
  signal?: AbortSignal,
): Promise<LearningProgress> {
  return unwrap(
    await context.client.GET('/api/v1/classes/{classId}/learning-progress', {
      ...(signal ? { signal } : {}),
      params: { header: apiHeaders(context.api), path: { classId } },
    }),
  );
}

export async function loadClassCurriculum(
  context: ReadContext,
  classId: string,
  signal?: AbortSignal,
) {
  const options = {
    ...(signal ? { signal } : {}),
    params: { header: apiHeaders(context.api), path: { classId } },
  };
  const [curriculum, activities] = await Promise.all([
    context.client.GET('/api/v1/classes/{classId}/curriculum', options),
    iterateCollection<CurriculumActivity>(
      async (cursor) =>
        unwrap(
          await context.client.GET(
            '/api/v1/classes/{classId}/curriculum/activities',
            {
              ...options,
              params: {
                ...options.params,
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            },
          ),
        ),
      { maxPages: 20, ...(signal ? { signal } : {}) },
    ),
  ]);
  return {
    curriculum: unwrapOptional(curriculum),
    activities: inLessonOrder(activities.items),
    activitiesComplete: activities.complete,
  };
}

export function loadClassSchedule(
  context: ReadContext,
  classId: string,
  signal?: AbortSignal,
) {
  return iterateCollection<ScheduleSession>(
    async (cursor) =>
      unwrap(
        await context.client.GET('/api/v1/classes/{classId}/schedule', {
          ...(signal ? { signal } : {}),
          params: {
            header: apiHeaders(context.api),
            path: { classId },
            query: { limit: 50, ...(cursor ? { cursor } : {}) },
          },
        }),
      ),
    { maxPages: 20, ...(signal ? { signal } : {}) },
  );
}

export function listPrivateNotes(
  context: ReadContext,
  classId: string,
  lessonId: string,
  signal?: AbortSignal,
): Promise<PrivateNote[]> {
  return context.client
    .GET('/api/v1/classes/{classId}/lesson-notes', {
      ...(signal ? { signal } : {}),
      params: {
        header: apiHeaders(context.api),
        path: { classId },
        query: { lessonId, limit: 99 },
      },
    })
    .then((result) => unwrap(result).items);
}
