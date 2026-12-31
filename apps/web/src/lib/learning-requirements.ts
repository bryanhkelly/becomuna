import type { paths } from '@becomuna/sdk';

/**
 * Program learning requirements: what an offering version requires and the
 * draft that adds one. Pure presentation helpers; program-pathway.ts reads
 * where a learner stands.
 */

type Json<
  P extends keyof paths,
  M extends 'get' | 'post',
> = paths[P][M] extends {
  responses: { 200: { content: { 'application/json': infer T } } };
}
  ? T
  : never;

export type LearningRequirement = Json<
  '/api/v1/offering-versions/{offeringVersionId}/learning-requirements',
  'get'
>['items'][number];
export type RequirementAssignment = Json<
  '/api/v1/enrollments/{enrollmentId}/learner-requirement-assignments',
  'get'
>['items'][number];
export type AssignmentState = RequirementAssignment['state'];

/** The name staff gave the requirement, kept in its rule. */
export function requirementTitle(
  requirement: Pick<LearningRequirement, 'rule'> | undefined,
): string {
  const title = requirement?.rule['title'];
  return typeof title === 'string' && title.trim()
    ? title.trim()
    : 'Program requirement';
}

export interface RequirementDraft {
  title: string;
  description: string;
  evidence: 'course' | 'competency';
  versionId: string;
  refreshAfterDays: string;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function requirementDraftErrors(
  draft: RequirementDraft,
): Partial<Record<keyof RequirementDraft, string>> {
  const errors: Partial<Record<keyof RequirementDraft, string>> = {};
  if (!draft.title.trim()) errors.title = 'Name the requirement.';
  if (draft.title.trim().length > 200)
    errors.title = 'Use 200 characters or fewer.';
  if (!uuid.test(draft.versionId.trim()))
    errors.versionId =
      draft.evidence === 'course'
        ? 'Enter the course version reference.'
        : 'Enter the competency version reference.';
  const days = draft.refreshAfterDays.trim();
  if (days && !/^\d+$/.test(days))
    errors.refreshAfterDays = 'Enter whole days.';
  else if (days && (Number(days) < 1 || Number(days) > 36500))
    errors.refreshAfterDays = 'Enter 1 to 36500 days.';
  return errors;
}

/** The definition body, without the operation and retry identity. */
export function requirementDefinition(draft: RequirementDraft) {
  const versionId = draft.versionId.trim();
  const days = draft.refreshAfterDays.trim();
  const description = draft.description.trim();
  return {
    ...(draft.evidence === 'course'
      ? { requiredCourseVersionId: versionId }
      : { competencyVersionId: versionId }),
    ...(days ? { refreshAfterDays: Number(days) } : {}),
    rule: {
      title: draft.title.trim(),
      ...(description ? { description } : {}),
    },
  };
}
