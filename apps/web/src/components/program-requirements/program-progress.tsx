import { EmptyState, QueryState, Stack } from '@becomuna/brentwood';
import { useMemo } from 'react';
import {
  useEnrollmentPlacements,
  useMyProgramEnrollments,
  type MyProgramEnrollment,
} from '../../lib/enrollment-queries.js';
import {
  programEnrollmentGroups,
  type ProgramEnrollmentGroup,
} from '../../lib/enrollment-lifecycle.js';
import { useEnrollmentOutcomeOptions } from '../../lib/learning-requirement-queries.js';
import { collectPersonalClassPlacements } from '../../lib/learner-data.js';
import { queryView } from '../../lib/page-state.js';
import { useOptionalSdkQuery } from '../../lib/query.js';
import { recordPath } from '../../lib/record-routes.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { RecordLinks } from '../person-record-links.js';
import { EnrollmentHistoryPanel } from './enrollment-history-panel.js';
import { EnrollmentRequirementsPanel } from './enrollment-requirements-panel.js';
import { LearnerRequirementAction } from './learner-requirement-action.js';

/**
 * A learner's, or a guardian's, program progress: each program enrollment's
 * requirements and its recorded history, whether or not a class placement
 * exists yet. The learner or a guardian may record a requirement as met with
 * a completed class that meets it; registrars record waivers and changes from
 * the learner's person record.
 */
export function ProgramProgress({
  learnerId,
  mayReadGrades = false,
}: {
  /** A guardian's child; without one, the signed-in learner. */
  learnerId?: string;
  /** The guardian's relationship covers the child's grades. */
  mayReadGrades?: boolean;
}) {
  const family = learnerId !== undefined;
  const { client, context, scopeKey } = useScopedSdk();
  const enrollments = useMyProgramEnrollments();
  const placements = useEnrollmentPlacements();
  const participation = useOptionalSdkQuery(
    !family,
    `${scopeKey}:program-progress:participation`,
    (signal) =>
      collectPersonalClassPlacements({ api: context, client }, signal),
  );
  const placementsByEnrollment = useMemo(
    () =>
      new Map(
        programEnrollmentGroups(
          placements.data?.items ?? [],
          new Map(
            (participation.data?.items ?? []).map((item) => [
              item.classId,
              item.title,
            ]),
          ),
        ).map((group) => [group.enrollmentId, group.placements]),
      ),
    [placements.data, participation.data],
  );
  // A guardian sees their dependents' enrollments; a learner their own.
  const items = (enrollments.data?.items ?? []).filter(
    (item) =>
      (family ? item.personId === learnerId : item.isSelf) &&
      item.state !== 'cancelled',
  );
  return (
    <QueryState
      state={queryView(enrollments, 'Loading program enrollments.')}
      onRetry={() => void enrollments.refetch()}
    >
      {items.length ? (
        <Stack gap="relaxed">
          {items.map((enrollment) => (
            <EnrollmentProgress
              key={enrollment.enrollmentId}
              enrollment={enrollment}
              placements={
                placementsByEnrollment.get(enrollment.enrollmentId) ?? []
              }
              family={family}
              mayReadGrades={mayReadGrades}
            />
          ))}
        </Stack>
      ) : (
        <EmptyState
          title="No program enrollments"
          description={
            family
              ? 'Program requirements appear here once this child is enrolled in a program.'
              : 'Program requirements appear here once you are enrolled in a program.'
          }
        />
      )}
    </QueryState>
  );
}

function EnrollmentProgress({
  enrollment,
  placements,
  family,
  mayReadGrades,
}: {
  enrollment: MyProgramEnrollment;
  placements: ProgramEnrollmentGroup['placements'];
  family: boolean;
  mayReadGrades: boolean;
}) {
  const name = enrollment.deploymentName;
  const outcomes = useEnrollmentOutcomeOptions(enrollment.enrollmentId, true);
  return (
    <Stack>
      <EnrollmentRequirementsPanel
        enrollmentId={enrollment.enrollmentId}
        offeringVersionId={undefined}
        title={`${name} requirements`}
        actions={({ assignment, title, refresh }) => (
          <LearnerRequirementAction
            assignment={assignment}
            title={title}
            outcomes={outcomes.data ?? []}
            refresh={async () => {
              await Promise.all([refresh(), outcomes.refetch()]);
            }}
          />
        )}
      />
      {placements.length && (!family || mayReadGrades) ? (
        <RecordLinks
          label={`Classes in ${name}`}
          links={placements.map((item) =>
            family
              ? {
                  href: recordPath({
                    kind: 'class',
                    classId: item.classId,
                    view: {
                      as: 'family-grades',
                      learnerId: enrollment.personId,
                    },
                  }),
                  label: `${item.classTitle} grades`,
                }
              : {
                  href: recordPath({
                    kind: 'class',
                    classId: item.classId,
                    view: { as: 'learner' },
                  }),
                  label: item.classTitle,
                },
          )}
        />
      ) : (
        <p>Not yet placed in a class for this program.</p>
      )}
      <EnrollmentHistoryPanel
        enrollmentId={enrollment.enrollmentId}
        placements={placements}
      />
    </Stack>
  );
}
