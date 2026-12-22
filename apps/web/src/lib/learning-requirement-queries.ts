import { iterateCollection, type paths } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { formatDate } from './format.js';
import type {
  ClassLifecycleEvent,
  ProgramLifecycleEvent,
} from './enrollment-lifecycle.js';
import type {
  LearningRequirement,
  RequirementAssignment,
} from './learning-requirements.js';
import { useOptionalSdkQuery, useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

const page = (cursor: string | null | undefined) => ({
  limit: 99,
  ...(cursor ? { cursor } : {}),
});

/** The requirements an offering version defines, readable with catalog access. */
export function useOfferingRequirements(offeringVersionId: string | undefined) {
  const { client, headers, scopeKey } = useScopedSdk();
  const id = offeringVersionId ?? '';
  return useOptionalSdkQuery(
    Boolean(id),
    `${scopeKey}:offering-version:${id}:learning-requirements`,
    (signal) =>
      iterateCollection<LearningRequirement>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/offering-versions/{offeringVersionId}/learning-requirements',
              {
                headers,
                signal,
                params: {
                  path: { offeringVersionId: id },
                  query: page(cursor),
                },
              },
            ),
          ),
        { signal },
      ),
  );
}

/** The learner's requirement assignments for one program enrollment. */
export function useRequirementAssignments(enrollmentId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:enrollment:${enrollmentId}:requirement-assignments`,
    (signal) =>
      iterateCollection<RequirementAssignment>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/enrollments/{enrollmentId}/learner-requirement-assignments',
              {
                headers,
                signal,
                params: { path: { enrollmentId }, query: page(cursor) },
              },
            ),
          ),
        { signal },
      ),
  );
}

export function useProgramLifecycle(enrollmentId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:enrollment:${enrollmentId}:lifecycle`,
    (signal) =>
      iterateCollection<ProgramLifecycleEvent>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/enrollments/{enrollmentId}/lifecycle-events',
              {
                headers,
                signal,
                params: { path: { enrollmentId }, query: page(cursor) },
              },
            ),
          ),
        { signal },
      ),
  );
}

export function useClassPlacementLifecycle(
  classEnrollmentId: string,
  enabled: boolean,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    enabled,
    `${scopeKey}:class-enrollment:${classEnrollmentId}:lifecycle`,
    (signal) =>
      iterateCollection<ClassLifecycleEvent>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/class-enrollments/{classEnrollmentId}/lifecycle-events',
              {
                headers,
                signal,
                params: { path: { classEnrollmentId }, query: page(cursor) },
              },
            ),
          ),
        { signal },
      ),
  );
}

/** A deployment's program name and offering version, when readable. */
export function useDeploymentProgram(deploymentId: string | undefined) {
  const { client, headers, scopeKey } = useScopedSdk();
  const id = deploymentId ?? '';
  return useOptionalSdkQuery(
    Boolean(id),
    `${scopeKey}:deployment:${id}:program`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/deployments/{deploymentId}', {
          headers,
          signal,
          params: { path: { deploymentId: id } },
        }),
      ),
  );
}

export interface OutcomeOption {
  value: string;
  label: string;
}

/**
 * Current class outcomes for one learner in the given classes, from the
 * credential-eligible outcome read staff already use for awards. A class whose
 * outcomes could not be read leaves the choices incomplete, and says so.
 */
export function useLearnerOutcomes(
  personId: string,
  classes: readonly { classId: string; classTitle: string }[],
  enabled: boolean,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  const key = classes.map((item) => item.classId).join(',');
  return useOptionalSdkQuery(
    enabled && classes.length > 0,
    `${scopeKey}:learner:${personId}:outcomes:${key}`,
    async (signal) => {
      const options: OutcomeOption[] = [];
      const unread: string[] = [];
      for (const item of classes) {
        const outcomes = await iterateCollection(
          async (cursor) =>
            unwrap(
              await client.GET(
                '/api/v1/classes/{classId}/credential-eligible-outcomes',
                {
                  headers,
                  signal,
                  params: {
                    path: { classId: item.classId },
                    query: page(cursor),
                  },
                },
              ),
            ),
          { signal },
        ).catch((cause: unknown) => {
          if (signal.aborted) throw cause;
          unread.push(item.classTitle);
          return undefined;
        });
        for (const outcome of outcomes?.items ?? []) {
          if (outcome.learnerId !== personId) continue;
          options.push({
            value: outcome.id,
            label: `${item.classTitle} · completed ${formatDate(outcome.completedAt, { empty: 'date not recorded' })}`,
          });
        }
      }
      return { options, unread };
    },
  );
}

export type EnrollmentRequirementDetail =
  paths['/api/v1/enrollments/{enrollmentId}/requirements']['get']['responses'][200]['content']['application/json']['items'][number];
export type EnrollmentOutcomeOption =
  paths['/api/v1/enrollments/{enrollmentId}/outcome-options']['get']['responses'][200]['content']['application/json']['items'][number];

/**
 * An enrollment's requirements with the titles their author wrote, readable
 * by the learner, their guardians and enrollment staff without catalog access.
 */
export function useEnrollmentRequirementDetails(enrollmentId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:enrollment:${enrollmentId}:requirement-details`,
    (signal) =>
      iterateCollection<EnrollmentRequirementDetail>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/enrollments/{enrollmentId}/requirements',
              {
                headers,
                signal,
                params: { path: { enrollmentId }, query: page(cursor) },
              },
            ),
          ),
        { signal },
      ),
  );
}

/**
 * The learner's current class outcomes in the enrollment's program, each with
 * the open requirements it meets, for a learner or guardian to cite.
 */
export function useEnrollmentOutcomeOptions(
  enrollmentId: string,
  enabled: boolean,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    enabled,
    `${scopeKey}:enrollment:${enrollmentId}:outcome-options`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/enrollments/{enrollmentId}/outcome-options', {
          headers,
          signal,
          params: { path: { enrollmentId } },
        }),
      ).items,
  );
}
