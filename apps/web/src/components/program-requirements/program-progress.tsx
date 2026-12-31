import { EmptyState, Notice, QueryState, Stack } from '@becomuna/brentwood';
import { useMemo } from 'react';
import { useMyEnrollmentDeferrals } from '../../lib/admission-follow-up.js';
import { useEnrollmentPlacements } from '../../lib/enrollment-queries.js';
import {
  programEnrollmentGroups,
  type ProgramEnrollmentGroup,
} from '../../lib/enrollment-lifecycle.js';
import { useEnrollmentOutcomeOptions } from '../../lib/learning-requirement-queries.js';
import { collectPersonalClassPlacements } from '../../lib/learner-data.js';
import { queryView } from '../../lib/page-state.js';
import type { Pathway, PathwayStep } from '../../lib/program-pathway.js';
import { useMyProgramPathways } from '../../lib/program-pathway-queries.js';
import { useOptionalSdkQuery } from '../../lib/query.js';
import { recordPath } from '../../lib/record-routes.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { RecordLinks } from '../person-record-links.js';
import { formatDay } from '../enrollment-deferral.js';
import { EarlierLearning } from './earlier-learning.js';
import { EnrollmentPlan } from './enrollment-plan.js';
import { EnrollmentHistoryPanel } from './enrollment-history-panel.js';
import { LearnerRequirementAction } from './learner-requirement-action.js';
import { PathwayPanel } from './pathway-panel.js';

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
  const enrollments = useMyProgramPathways();
  const placements = useEnrollmentPlacements();
  const deferrals = useMyEnrollmentDeferrals();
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
              pathway={enrollment}
              refresh={enrollments.refetch}
              returnsOn={
                deferrals.data?.items.find(
                  (item) => item.enrollmentId === enrollment.enrollmentId,
                )?.returnOn
              }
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

/** The class a learner is in, or the registration page of one they may join. */
function ownStepHref(step: PathwayStep): string | undefined {
  if (!step.classId) return undefined;
  if (
    step.status === 'in_progress' ||
    step.status === 'registered' ||
    step.status === 'completed'
  )
    return recordPath({
      kind: 'class',
      classId: step.classId,
      view: { as: 'learner' },
    });
  return step.registrationOpen && step.status === 'available'
    ? `/register/${step.classId}`
    : undefined;
}

function EnrollmentProgress({
  pathway,
  refresh,
  returnsOn,
  placements,
  family,
  mayReadGrades,
}: {
  pathway: Pathway;
  refresh: () => Promise<void>;
  /** The day a paused enrollment is expected to go on. */
  returnsOn: string | undefined;
  placements: ProgramEnrollmentGroup['placements'];
  family: boolean;
  mayReadGrades: boolean;
}) {
  const name = pathway.deploymentName;
  const outcomes = useEnrollmentOutcomeOptions(pathway.enrollmentId, true);
  return (
    <Stack>
      {returnsOn ? (
        <Notice tone="info">
          {`Paused until ${formatDay(returnsOn)}. Everything finished or recognized so far still counts. Class places were given up, so choose classes again after the break.`}
        </Notice>
      ) : null}
      <PathwayPanel
        title={`${name} requirements`}
        pathway={pathway}
        {...(family ? {} : { stepHref: ownStepHref })}
        actions={(step) => (
          <LearnerRequirementAction
            step={step}
            outcomes={outcomes.data ?? []}
            refresh={async () => {
              await Promise.all([refresh(), outcomes.refetch()]);
            }}
          />
        )}
      />
      {pathway.state === 'pending' || pathway.state === 'active' ? (
        <EnrollmentPlan
          enrollmentId={pathway.enrollmentId}
          steps={pathway.steps}
          refresh={refresh}
        />
      ) : null}
      <EarlierLearning
        enrollmentId={pathway.enrollmentId}
        steps={pathway.steps}
        refresh={refresh}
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
                      learnerId: pathway.personId,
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
        enrollmentId={pathway.enrollmentId}
        placements={placements}
      />
    </Stack>
  );
}
