import type { paths } from '@becomuna/sdk';
import { ApiRequestError } from './api-error.js';
import { recordPath } from './record-routes.js';
import { readableCode } from './person-record.js';

/**
 * Pure rules for administering, scoring and reviewing assessments: who can be
 * chosen for a responsibility and where each next step opens.
 */

export type ClassAssessmentResult =
  paths['/api/v1/classes/{classId}/assessment-results']['get']['responses'][200]['content']['application/json']['items'][number];
export type AssessmentResultStep = ClassAssessmentResult['step'];

/** What each result waits for, in the order it is done. */
export const resultStepLabels: Record<AssessmentResultStep, string> = {
  review: 'Waiting for a review',
  returned: 'Returned to its scorer',
  add: 'Accepted, not in the gradebook yet',
  release: 'In the gradebook, not released',
  rejected: 'Rejected',
  done: 'Done',
};
export const stepsToFinish: readonly AssessmentResultStep[] = [
  'review',
  'returned',
  'add',
  'release',
];

/** Names one attempt the same way for its scorer and its reviewer. */
export const attemptLabel = (attemptId: string) =>
  `Attempt ${attemptId.slice(0, 8)}`;

/** The server refused because the record is not the one that was read. */
export const isChangedSince = (error: unknown) =>
  error instanceof ApiRequestError && error.body?.code === 'conflict_revision';

/** A return or rejection must explain itself; acceptance may. */
export function reviewReasonError(
  decision: unknown,
  reason: unknown,
): string | undefined {
  const text = typeof reason === 'string' ? reason.trim() : '';
  return decision !== 'accepted' && !text
    ? 'Enter a reason to return or reject the result.'
    : undefined;
}

type RoleAssignment = {
  assignmentId: string;
  personId: string;
  givenName: string;
  familyName: string;
  roleCode: string;
  scopeKind: string;
  state: string;
};

/** Active role assignments, optionally one person's, as select options. */
export function roleAssignmentOptions(
  rows: readonly RoleAssignment[],
  personId?: string,
): { value: string; label: string; personId: string }[] {
  return rows
    .filter(
      (row) =>
        row.state === 'active' && (!personId || row.personId === personId),
    )
    .map((row) => ({
      value: row.assignmentId,
      personId: row.personId,
      label: `${personId ? '' : `${row.givenName} ${row.familyName} · `}${readableCode(row.roleCode)} · ${readableCode(row.scopeKind)} scope`,
    }));
}

/** The learner's address for an administration in this Class. */
export function learnerAssessmentPath(
  classId: string,
  administrationId: string,
) {
  return recordPath({ kind: 'assessment', classId, administrationId });
}

export function scoringPath(scoringAssignmentId: string, classId?: string) {
  return `/assessment-scoring/${encodeURIComponent(scoringAssignmentId)}${classId ? `?classId=${encodeURIComponent(classId)}` : ''}`;
}
