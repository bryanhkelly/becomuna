import { codeLabel } from './format.js';

/** What people call each credit type. */
export const creditModeLabels: Readonly<Record<string, string>> = {
  credit: 'For credit',
  noncredit: 'Not for credit',
  audit: 'Audit',
};

export interface NamedEnrollment {
  id: string;
  learner: string;
  classId: string;
  className: string;
  deploymentId: string;
  programName: string;
  state: string;
  mode: string;
}

/**
 * Class enrollments by name. The enrollment list carries ids only, so the
 * names come from the person's own program enrollments and current classes. A
 * name not among them is described, and an id is never shown.
 */
export function namedEnrollments(
  placements: readonly {
    enrollmentId: string;
    deploymentId: string;
    classEnrollmentId: string;
    classId: string;
    state: string;
    creditMode: string;
  }[],
  enrollments: readonly {
    enrollmentId: string;
    givenName: string;
    familyName: string;
    deploymentName: string;
  }[],
  classes: readonly { classId: string; classTitle: string }[],
): NamedEnrollment[] {
  const programs = new Map(
    enrollments.map((item) => [item.enrollmentId, item]),
  );
  const titles = new Map(
    classes.map((item) => [item.classId, item.classTitle]),
  );
  return placements.map((item) => {
    const program = programs.get(item.enrollmentId);
    return {
      id: item.classEnrollmentId,
      learner: program
        ? `${program.givenName} ${program.familyName}`.trim()
        : 'Name not available',
      classId: item.classId,
      className:
        titles.get(item.classId) ??
        (program ? `Class in ${program.deploymentName}` : 'Open the class'),
      deploymentId: item.deploymentId,
      programName: program?.deploymentName ?? 'Open the program',
      state: codeLabel(item.state),
      mode: creditModeLabels[item.creditMode] ?? codeLabel(item.creditMode),
    };
  });
}
