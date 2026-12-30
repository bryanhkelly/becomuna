import { codeLabel } from './format.js';
import {
  isPersonalContext,
  type PersonalIdentity,
} from './personal-context.js';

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

/** Exact record identities carried by a handoff from People, a Class or a site program. */
export type StaffEnrollmentFilter = {
  personId?: string;
  classId?: string;
  deploymentId?: string;
};

export function hasStaffEnrollmentFilter(filter: StaffEnrollmentFilter) {
  return Boolean(filter.personId || filter.classId || filter.deploymentId);
}

/** Filter the authorized staff collection by identities, never by names. */
export function matchingStaffEnrollments<
  T extends { personId: string; classId: string; deploymentId: string },
>(items: readonly T[], filter: StaffEnrollmentFilter): T[] {
  return items.filter(
    (item) =>
      (!filter.personId || item.personId === filter.personId) &&
      (!filter.classId || item.classId === filter.classId) &&
      (!filter.deploymentId || item.deploymentId === filter.deploymentId),
  );
}

/** Class enrollments of the site's learners, which the API already names. */
export function siteEnrollments(
  items: readonly {
    classEnrollmentId: string;
    learnerName: string;
    classId: string;
    classTitle: string;
    deploymentId: string;
    deploymentName: string;
    state: string;
    creditMode: string;
  }[],
): NamedEnrollment[] {
  return items.map((item) => ({
    id: item.classEnrollmentId,
    learner: item.learnerName,
    classId: item.classId,
    className: item.classTitle,
    deploymentId: item.deploymentId,
    programName: item.deploymentName,
    state: codeLabel(item.state),
    mode: creditModeLabels[item.creditMode] ?? codeLabel(item.creditMode),
  }));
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

/**
 * Whether the page lists the workspace's enrollments: for staff who manage it
 * or write its enrollment, as themselves. The API decides each read.
 */
export function readsSiteEnrollments(
  session:
    | (PersonalIdentity & {
        workspace: {
          organizationId: string | null;
          capabilities: readonly string[];
        };
      })
    | undefined,
): boolean {
  return (
    Boolean(session?.workspace.organizationId) &&
    isPersonalContext(session) &&
    ['write_enrollment', 'manage_organization'].some((capability) =>
      session?.workspace.capabilities.includes(capability),
    )
  );
}
