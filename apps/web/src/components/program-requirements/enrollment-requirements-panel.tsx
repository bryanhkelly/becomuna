import { QueryState } from '@becomuna/brentwood';
import type { ReactNode } from 'react';
import { useOfferingRequirements } from '../../lib/learning-requirement-queries.js';
import type { LearningRequirement } from '../../lib/learning-requirements.js';
import { queryView } from '../../lib/page-state.js';
import type { PathwayStep } from '../../lib/program-pathway.js';
import { useEnrollmentPathway } from '../../lib/program-pathway-queries.js';
import { recordPath } from '../../lib/record-routes.js';
import { EarlierLearning } from './earlier-learning.js';
import { EnrollmentPlan } from './enrollment-plan.js';
import { PathwayPanel } from './pathway-panel.js';

/** One learner's pathway for staff, with the changes they may make to it. */
export function EnrollmentRequirementsPanel({
  enrollmentId,
  offeringVersionId,
  current = false,
  actions,
  commands,
}: {
  enrollmentId: string;
  offeringVersionId: string | undefined;
  /** The enrollment goes on, so what comes next can be planned. */
  current?: boolean;
  actions?: (row: {
    step: PathwayStep;
    refresh: () => Promise<void>;
  }) => ReactNode;
  commands?: (context: {
    unassigned: readonly LearningRequirement[] | undefined;
    refresh: () => Promise<void>;
  }) => ReactNode;
}) {
  const pathway = useEnrollmentPathway(enrollmentId);
  const requirements = useOfferingRequirements(offeringVersionId);
  const { refetch } = pathway;
  const refresh = async () => {
    await refetch();
  };
  const given = new Set(pathway.data?.steps.map((step) => step.requirementId));
  return (
    <>
      <QueryState
        state={queryView(pathway, 'Loading program requirements.')}
        onRetry={() => void refetch()}
      >
        {pathway.data ? (
          <>
            <PathwayPanel
              title="Program requirements"
              pathway={pathway.data}
              stepHref={(step) =>
                step.classId
                  ? recordPath({ kind: 'class', classId: step.classId })
                  : undefined
              }
              {...(actions
                ? { actions: (step: PathwayStep) => actions({ step, refresh }) }
                : {})}
            />
            {current ? (
              <EnrollmentPlan
                enrollmentId={enrollmentId}
                steps={pathway.data.steps}
                refresh={refresh}
              />
            ) : null}
            <EarlierLearning
              enrollmentId={enrollmentId}
              steps={pathway.data.steps}
              refresh={refresh}
            />
          </>
        ) : null}
      </QueryState>
      {commands?.({
        unassigned:
          requirements.data && pathway.data
            ? requirements.data.items.filter(
                (item) => !given.has(item.requirementId),
              )
            : undefined,
        refresh,
      })}
    </>
  );
}
