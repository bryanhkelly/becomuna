import { Notice, Panel, RecordFacts, Stack } from '@becomuna/brentwood';
import { useState } from 'react';
import {
  AssessmentAdministrationAccess,
  type RosterRow,
} from './assessment-administration-access.js';
import { AssessmentAdministrationCreate } from './assessment-administration-create.js';
import { AssessmentFormAuthoring } from './assessment-form-authoring.js';
import { AssessmentItemAuthoring } from './assessment-item-authoring.js';
import { PlannedAssessments } from './class-planned-work.js';
import { AssessmentResultGovernance } from './assessment-result-governance.js';
import { CopyTextButton } from './share-actions.js';
import {
  emptyLifecycle,
  lifecycleStage,
  stageLabels,
  type AssessmentLifecycle,
} from '../lib/assessment-authoring.js';
import { learnerAssessmentPath } from '../lib/assessment-governance.js';
import { purposeLabels } from '../lib/assessment-labels.js';
import { useClassPlannedWork } from '../lib/planned-work.js';
import { applicationUrl } from '../lib/share.js';
import { useRoleAssignments } from '../lib/use-role-assignments.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/**
 * The staff Class workspace's Assessments view: author items and a form,
 * administer it to this Class, appoint scorers, grant learner access and
 * review results, following the Brentwood reference assessment lifecycle.
 */
export function ClassAssessmentsTab({
  classId,
  organizationId,
  roster,
  rosterPartial,
}: {
  classId: string;
  /** The organization whose directory this workspace reads, when it may. */
  organizationId: string | undefined;
  roster: readonly RosterRow[];
  rosterPartial: boolean;
}) {
  const { session } = useScopedSdk();
  const [lifecycle, setLifecycle] =
    useState<AssessmentLifecycle>(emptyLifecycle);
  const roles = useRoleAssignments(organizationId, classId);
  const plannedWork = useClassPlannedWork(classId);
  const workspace = session?.workspace;
  const canAuthor = Boolean(workspace?.capabilities.includes('write_catalog'));
  const owner = workspace?.organizationId ?? '';
  const stage = lifecycleStage(lifecycle);
  const administration = lifecycle.administration;
  const update = (
    next: (current: AssessmentLifecycle) => AssessmentLifecycle,
  ) => setLifecycle(next);
  const learnerLink = administration
    ? applicationUrl(
        learnerAssessmentPath(classId, administration.administrationId),
      )
    : '';
  return (
    <div className="page-stack">
      <Panel
        title="Assessment authoring and administration"
        description="Assessments are authored once in an organization item bank and administered to this Class. Learners take them from the Class Assessment view; scorers work from their scoring assignment."
      >
        <Stack>
          <RecordFacts
            columns={3}
            items={[
              { id: 'stage', label: 'Next step', value: stageLabels[stage] },
              {
                id: 'purpose',
                label: 'Purpose',
                value: administration
                  ? purposeLabels[administration.purpose]
                  : 'Not administered',
              },
              {
                id: 'access',
                label: 'Access grant',
                value: !administration
                  ? 'Not administered'
                  : administration.requiresAccessGrant
                    ? `${lifecycle.grants.length} granted`
                    : 'Not required',
              },
              {
                id: 'scorer',
                label: 'Scorer',
                value:
                  lifecycle.scorers.map((item) => item.label).join(', ') ||
                  'Not appointed',
              },
              {
                id: 'review',
                label: 'Result review',
                value: !administration
                  ? 'Not administered'
                  : administration.requiresResultReview
                    ? 'Required'
                    : 'Not required',
              },
            ]}
          />
          {administration?.state === 'open' ? (
            <CopyTextButton
              text={learnerLink}
              label="Copy learner assessment link"
              manualLabel="Learner assessment link"
            />
          ) : null}
        </Stack>
      </Panel>
      {administration ? null : (
        <PlannedAssessments
          work={plannedWork}
          chosen={lifecycle.form?.versionId}
          onChoose={(form) => update((current) => ({ ...current, form }))}
        />
      )}
      {canAuthor ? (
        <>
          <AssessmentItemAuthoring lifecycle={lifecycle} update={update} />
          <AssessmentFormAuthoring
            organizationId={owner}
            lifecycle={lifecycle}
            update={update}
          />
        </>
      ) : (
        <Notice>
          Authoring items and assessment forms requires catalog authority in the
          owning organization. You can still administer an assessment your
          organization has published.
        </Notice>
      )}
      <AssessmentAdministrationCreate
        classId={classId}
        lifecycle={lifecycle}
        update={update}
      />
      {rosterPartial ? (
        <Notice tone="attention">
          Additional learners may exist beyond the returned roster.
        </Notice>
      ) : null}
      <AssessmentAdministrationAccess
        classId={classId}
        lifecycle={lifecycle}
        update={update}
        roster={roster}
        roles={roles}
      />
      <AssessmentResultGovernance
        results={[]}
        organizationId={organizationId}
        classId={classId}
      />
    </div>
  );
}
