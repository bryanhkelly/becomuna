import type {
  PersonClassEnrollment,
  PersonDetails,
  PersonRecord,
} from './person-record.js';
import {
  isPersonalContext,
  type PersonalIdentity,
} from './personal-context.js';
import { siteIsPartOfProgram } from './workspace-reach.js';

/** A staff action uses the effective workspace, never permission inferred from
 * a person's profile or from a readable admissions or credential collection. */
type LearnerWorkspace = PersonalIdentity & {
  workspace: {
    organizationId: string | null;
    operationId: string | null;
    siteScoped: boolean;
    siteRunsOperation?: boolean | undefined;
    capabilities: readonly string[];
  };
};

export function learnerWorkspaceAccess(
  organizationId: string,
  session: LearnerWorkspace | undefined,
) {
  const workspace = session?.workspace;
  const active =
    workspace !== undefined &&
    workspace.organizationId === organizationId &&
    Boolean(workspace.operationId) &&
    isPersonalContext(session);
  const operationId = active ? workspace.operationId : null;
  const can = (capability: string) =>
    active && workspace.capabilities.includes(capability);
  const operationWide = active && !siteIsPartOfProgram(workspace);
  const enrollment = can('write_enrollment');
  return {
    operationId,
    enrollment,
    programEnrollment: enrollment && operationWide,
    gradebook: can('write_gradebook') && operationWide,
    manageOrganization: can('manage_organization') && !workspace?.siteScoped,
    attendance: operationWide && can('read_attendance'),
    academic: operationWide && can('read_academic_record'),
    support: can('read_student_support') || can('write_student_support'),
  };
}

export type LearnerWorkspaceAccess = ReturnType<typeof learnerWorkspaceAccess>;

/** The operation is checked against each placement, not merely the person.
 * Site/class authorization and transfer eligibility remain server decisions. */
export function canChangeClassPlacement(
  access: LearnerWorkspaceAccess,
  placement: Pick<PersonClassEnrollment, 'operationId' | 'state'>,
) {
  return (
    access.enrollment &&
    access.operationId === placement.operationId &&
    placement.state === 'active'
  );
}

/** Credit mode is taken from actual class placements. It is not the learner's
 * age, the whole program's credit policy, or an accreditation claim. */
export function placementCreditSummary(
  placements: readonly Pick<PersonClassEnrollment, 'creditMode'>[],
): string | null {
  const credit = placements.some((item) => item.creditMode === 'credit');
  const noncredit = placements.some((item) => item.creditMode === 'noncredit');
  return credit && noncredit
    ? 'Credit and noncredit classes'
    : credit
      ? 'Credit classes'
      : noncredit
        ? 'Noncredit classes'
        : null;
}

export function hasAcademicPath(
  record: Pick<PersonRecord, 'academicRecords' | 'classEnrollments'>,
  access: LearnerWorkspaceAccess,
) {
  return (
    access.academic &&
    (record.academicRecords.length > 0 ||
      record.classEnrollments.some(
        (item) =>
          item.operationId === access.operationId &&
          item.creditMode === 'credit',
      ))
  );
}

/** Distinct currently placed Classes; history and future placements do not
 * inflate the count, even when several enrollment records name one Class. */
export function currentLearnerClassCount(
  placements: readonly Pick<
    PersonClassEnrollment,
    'classId' | 'classState' | 'state' | 'startsAt' | 'endsAt'
  >[],
  now = Date.now(),
) {
  return new Set(
    placements
      .filter(
        (item) =>
          item.state === 'active' &&
          (item.classState === 'planned' || item.classState === 'active') &&
          Date.parse(item.startsAt) <= now &&
          (item.endsAt === null || Date.parse(item.endsAt) > now),
      )
      .map((item) => item.classId),
  ).size;
}

type IssuedCredential = NonNullable<PersonDetails['credentials']>[number];

/** Expiry is independent of course completion or official academic credit. */
export function learnerCredentialStatus(
  item: Pick<IssuedCredential, 'revokedAt' | 'expiresAt'>,
  now = Date.now(),
): { label: string; tone: 'success' | 'neutral' | 'attention' } {
  if (item.revokedAt) return { label: 'Revoked', tone: 'neutral' };
  if (item.expiresAt !== null) {
    const expiry = Date.parse(item.expiresAt);
    if (!Number.isFinite(expiry))
      return { label: 'Expiry unknown', tone: 'attention' };
    if (expiry <= now) return { label: 'Expired', tone: 'attention' };
  }
  return { label: 'Issued', tone: 'success' };
}
