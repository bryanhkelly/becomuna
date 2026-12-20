import { recordPath } from './record-routes.js';

/**
 * Pure rules for administering, scoring and reviewing assessments: who can be
 * chosen for a responsibility and where each next step opens.
 */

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
      label: `${personId ? '' : `${row.givenName} ${row.familyName} · `}${readable(row.roleCode)} · ${readable(row.scopeKind)} scope`,
    }));
}

function readable(code: string) {
  const text = code.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The learner's address for an administration in this Class. */
export function learnerAssessmentPath(
  classId: string,
  administrationId: string,
) {
  const path = recordPath({
    kind: 'class',
    classId,
    view: { as: 'learner', tab: 'assessment' },
  });
  return `${path}&administration=${encodeURIComponent(administrationId)}`;
}

export function scoringPath(scoringAssignmentId: string, classId?: string) {
  return `/assessment-scoring/${encodeURIComponent(scoringAssignmentId)}${classId ? `?classId=${encodeURIComponent(classId)}` : ''}`;
}
