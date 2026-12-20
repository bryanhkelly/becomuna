import type { paths } from '@becomuna/sdk';
import type { StatusTone } from './person-record.js';

/**
 * Program learning requirements: what an offering version requires, each
 * enrolled learner's assignment of it, and progress toward them. Pure
 * presentation helpers; the API decides access and every state change.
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

export const assignmentStateLabels: Record<AssignmentState, string> = {
  assigned: 'Not yet met',
  satisfied: 'Met',
  waived: 'Waived',
  expired: 'Expired',
  cancelled: 'Cancelled',
};

const assignmentTones: Record<AssignmentState, StatusTone> = {
  assigned: 'attention',
  satisfied: 'success',
  waived: 'info',
  expired: 'neutral',
  cancelled: 'neutral',
};

export function assignmentTone(state: AssignmentState): StatusTone {
  return assignmentTones[state];
}

/** Cancelled and expired assignments no longer count toward the program. */
export function currentAssignment(item: { state: AssignmentState }) {
  return item.state !== 'cancelled' && item.state !== 'expired';
}

/** The name staff gave the requirement, kept in its rule. */
export function requirementTitle(
  requirement: Pick<LearningRequirement, 'rule'> | undefined,
): string {
  const title = requirement?.rule['title'];
  return typeof title === 'string' && title.trim()
    ? title.trim()
    : 'Program requirement';
}

export function requirementDescription(
  requirement: Pick<LearningRequirement, 'rule'> | undefined,
): string {
  const text = requirement?.rule['description'];
  return typeof text === 'string' ? text.trim() : '';
}

/** How the requirement is met, in the words staff choose it by. */
export function requirementEvidence(
  requirement: Pick<
    LearningRequirement,
    'requiredCourseVersionId' | 'competencyVersionId' | 'refreshAfterDays'
  >,
): string {
  const kind = requirement.requiredCourseVersionId
    ? 'Course completion'
    : requirement.competencyVersionId
      ? 'Demonstrated competency'
      : 'Recorded outcome';
  return requirement.refreshAfterDays
    ? `${kind} · Renew every ${requirement.refreshAfterDays} days`
    : kind;
}

export interface RequirementProgress {
  met: number;
  open: number;
  total: number;
  summary: string;
}

/** Met and waived requirements count as complete; nothing is inferred. */
export function requirementProgress(
  assignments: readonly { state: AssignmentState }[],
): RequirementProgress {
  const current = assignments.filter(currentAssignment);
  const met = current.filter(
    (item) => item.state === 'satisfied' || item.state === 'waived',
  ).length;
  const open = current.length - met;
  const total = current.length;
  const summary = !total
    ? 'No requirements are assigned to this enrollment.'
    : open
      ? `${open} ${open === 1 ? 'requirement' : 'requirements'} not yet met.`
      : 'Every assigned requirement is met or waived.';
  return { met, open, total, summary };
}

/** Requirements of the version with no current assignment for the enrollment. */
export function unassignedRequirements(
  requirements: readonly LearningRequirement[],
  assignments: readonly RequirementAssignment[],
): LearningRequirement[] {
  const assigned = new Set(
    assignments.filter(currentAssignment).map((item) => item.requirementId),
  );
  return requirements.filter((item) => !assigned.has(item.requirementId));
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
