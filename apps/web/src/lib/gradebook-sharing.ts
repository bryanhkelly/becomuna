import { formText } from './operation-draft.js';

export const gradebookPermissions = [
  { value: 'read_gradebook', label: 'View grades' },
  { value: 'write_gradebook', label: 'View and record grades' },
] as const;

interface RoleAssignment {
  assignmentId: string;
  personId: string;
  givenName: string;
  familyName: string;
  roleCode: string;
  scopeKind: string;
  state: string;
  revokedAt: string | null;
}

export interface GradebookGrantee {
  value: string;
  label: string;
  personId: string;
}

/**
 * Teachers who can receive a learner's gradebook: an active teacher role
 * assignment held by someone other than the learner. The server also checks
 * the assignment covers the class and the person teaches it.
 */
export function gradebookGranteeOptions(
  assignments: readonly RoleAssignment[],
  learnerId: string,
): GradebookGrantee[] {
  return assignments
    .filter(
      (item) =>
        item.roleCode === 'teacher' &&
        item.state === 'active' &&
        !item.revokedAt &&
        item.personId !== learnerId,
    )
    .map((item) => ({
      value: item.assignmentId,
      personId: item.personId,
      label: `${item.givenName} ${item.familyName} (teacher, ${item.scopeKind.replaceAll('_', ' ')})`,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function gradebookGrantBody(
  values: Readonly<Record<string, unknown>> & { idempotencyKey: string },
  placements: readonly {
    classEnrollmentId: string;
    classTitle: string;
    operationId: string;
  }[],
  grantees: readonly GradebookGrantee[],
) {
  const placement = placements.find(
    (item) => item.classEnrollmentId === formText(values['classEnrollmentId']),
  );
  const grantee = grantees.find(
    (item) => item.value === formText(values['roleAssignmentId']),
  );
  if (!placement || !grantee) throw new Error('Choose a class and a teacher.');
  return {
    operationId: placement.operationId,
    classTitle: placement.classTitle,
    granteeLabel: grantee.label.replace(/ \(.*\)$/, ''),
    request: {
      classEnrollmentId: placement.classEnrollmentId,
      granteeId: grantee.personId,
      roleAssignmentId: grantee.value,
      permission:
        values['permission'] === 'write_gradebook'
          ? ('write_gradebook' as const)
          : ('read_gradebook' as const),
      evidenceVersionId: formText(values['evidenceVersionId']).trim(),
      attestation: formText(values['attestation']).trim(),
      idempotencyKey: values.idempotencyKey,
    },
  };
}
