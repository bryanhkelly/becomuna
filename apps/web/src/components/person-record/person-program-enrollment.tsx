import {
  Button,
  Inline,
  Notice,
  PageSection,
  Panel,
  RecordFacts,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { formatDate } from '../../lib/format.js';
import {
  learnerWorkspaceAccess,
  placementCreditSummary,
} from '../../lib/learner-record.js';
import {
  useDeploymentProgram,
  useLearnerOutcomes,
} from '../../lib/learning-requirement-queries.js';
import {
  personName,
  personRecordHref,
  readableCode,
  stateTone,
  type PersonRecord,
} from '../../lib/person-record.js';
import { recordPath } from '../../lib/record-routes.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { EnrollmentDeferral } from '../enrollment-deferral.js';
import { RecordLinks } from '../person-record-links.js';
import { AssignmentActions } from '../program-requirements/assignment-actions.js';
import {
  EndEnrollment,
  EnrollmentExit,
} from '../program-requirements/end-enrollment.js';
import { EnrollmentHistoryPanel } from '../program-requirements/enrollment-history-panel.js';
import { EnrollmentRequirementCommands } from '../program-requirements/enrollment-requirement-commands.js';
import { EnrollmentRequirementsPanel } from '../program-requirements/enrollment-requirements-panel.js';

/**
 * One program enrollment, opened in place on the person record's Learning
 * tab (`?section=learning&enrollment=<id>`): the program's requirements and
 * progress, registrar commands, and the recorded history of the enrollment
 * and its class placements. It reads the same person record as the tab.
 */
export function PersonProgramEnrollment({
  record,
  enrollmentId,
  refresh,
}: {
  record: PersonRecord;
  enrollmentId: string;
  refresh: () => Promise<void>;
}) {
  const { session } = useScopedSdk();
  const { organizationId, personId } = record;
  const enrollment = record.programEnrollments.find(
    (item) => item.enrollmentId === enrollmentId,
  );
  const placements = record.classEnrollments.filter(
    (item) => item.enrollmentId === enrollmentId,
  );
  const deployment = useDeploymentProgram(enrollment?.deploymentId);
  const access = learnerWorkspaceAccess(organizationId, session);
  const inOperation = enrollment?.operationId === access.operationId;
  const manages = inOperation && access.programEnrollment;
  const reconciles = inOperation && (manages || access.gradebook);
  const creditSummary = placementCreditSummary(placements);
  const academic =
    access.academic &&
    inOperation &&
    placements.some((item) => item.creditMode === 'credit');
  const outcomes = useLearnerOutcomes(personId, placements, reconciles);
  const outcomeOptions = outcomes.data?.options ?? [];
  const unreadOutcomes = outcomes.data?.unread ?? [];
  const programName = enrollment?.deploymentName ?? 'Program enrollment';
  const learner = personName(record);
  const back = (
    <Button asChild variant="secondary">
      <Link
        to={`${personRecordHref(organizationId, personId)}?section=learning`}
      >
        All programs and classes
      </Link>
    </Button>
  );

  if (!enrollment)
    return (
      <Stack>
        <Notice tone="attention">
          This program enrollment is not on {learner}&apos;s record, or you do
          not have access to it.
        </Notice>
        <Inline>{back}</Inline>
      </Stack>
    );
  return (
    <PageSection
      title={programName}
      description={`${learner} · Program enrollment requirements and history`}
      actions={
        <Inline>
          {back}
          <Button asChild variant="outline">
            <Link
              to={`${recordPath({
                kind: 'deployment',
                deploymentId: enrollment.deploymentId,
              })}?view=requirements`}
            >
              Program requirements
            </Link>
          </Button>
        </Inline>
      }
      headingLevel="h3"
    >
      <Stack gap="relaxed">
        <Panel title="Enrollment">
          <RecordFacts
            items={[
              {
                label: 'Status',
                value: (
                  <StatusBadge tone={stateTone(enrollment.state)}>
                    {readableCode(enrollment.state)}
                  </StatusBadge>
                ),
              },
              {
                label: 'Entry',
                value: enrollment.admissionOfferId
                  ? 'Admitted'
                  : 'Direct enrollment',
              },
              ...(creditSummary
                ? [{ label: 'Class credit modes', value: creditSummary }]
                : []),
              { label: 'Starts', value: formatDate(enrollment.startsAt) },
              {
                label: 'Ends',
                value: formatDate(enrollment.endsAt, { empty: 'Open' }),
              },
            ]}
          />
          <RecordLinks
            label={`Records for ${learner} in ${programName}`}
            links={[
              ...placements.map((item) => ({
                href: recordPath({ kind: 'class', classId: item.classId }),
                label: item.classTitle,
              })),
              ...(academic
                ? [
                    {
                      href: `/registrar?learnerId=${encodeURIComponent(personId)}`,
                      label: 'Grades, transcripts and academic records',
                    },
                  ]
                : []),
            ]}
          />
        </Panel>
        {manages ? (
          ['pending', 'active'].includes(enrollment.state) ? (
            <>
              <EnrollmentDeferral
                about={{ enrollmentId }}
                name={learner}
                refresh={refresh}
              />
              <EndEnrollment
                enrollmentId={enrollmentId}
                learner={learner}
                programName={programName}
                refresh={refresh}
              />
            </>
          ) : (
            <EnrollmentExit
              enrollmentId={enrollmentId}
              ended={['withdrawn', 'transferred'].includes(enrollment.state)}
            />
          )
        ) : null}
        {outcomes.error ? (
          <Notice tone="attention">
            Class outcomes could not be read, so no outcome can be chosen to
            meet a requirement. Reload the page to try again.
          </Notice>
        ) : unreadOutcomes.length > 0 ? (
          <Notice tone="attention">
            {`Outcomes from ${unreadOutcomes.join(', ')} could not be read and are missing from the outcome choices.`}
          </Notice>
        ) : null}
        <EnrollmentRequirementsPanel
          enrollmentId={enrollmentId}
          offeringVersionId={deployment.data?.offeringVersionId}
          current={manages && ['pending', 'active'].includes(enrollment.state)}
          {...(manages
            ? {
                actions: ({ step, refresh }) => (
                  <AssignmentActions
                    assignmentId={step.assignmentId}
                    state={step.state}
                    title={step.title}
                    outcomes={outcomeOptions}
                    refresh={refresh}
                  />
                ),
              }
            : {})}
          {...(reconciles
            ? {
                commands: ({ unassigned, refresh }) => (
                  <EnrollmentRequirementCommands
                    enrollmentId={enrollmentId}
                    manages={manages}
                    unassigned={unassigned}
                    outcomes={outcomeOptions}
                    refresh={refresh}
                  />
                ),
              }
            : {})}
        />
        <EnrollmentHistoryPanel
          enrollmentId={enrollmentId}
          placements={placements}
        />
      </Stack>
    </PageSection>
  );
}
