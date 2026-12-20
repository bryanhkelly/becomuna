import {
  Button,
  Notice,
  PageFrame,
  PageHeader,
  Panel,
  QueryState,
  RecordFacts,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { RecordLinks } from '../components/person-record-links.js';
import { AssignmentActions } from '../components/program-requirements/assignment-actions.js';
import { EnrollmentHistoryPanel } from '../components/program-requirements/enrollment-history-panel.js';
import { EnrollmentRequirementCommands } from '../components/program-requirements/enrollment-requirement-commands.js';
import { EnrollmentRequirementsPanel } from '../components/program-requirements/enrollment-requirements-panel.js';
import { unwrap } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import {
  useDeploymentProgram,
  useLearnerOutcomes,
} from '../lib/learning-requirement-queries.js';
import { queryView } from '../lib/page-state.js';
import {
  personName,
  personRecordHref,
  readableCode,
  stateTone,
} from '../lib/person-record.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/**
 * One learner's program enrollment, opened from their person record: the
 * program's requirements and progress, registrar commands, and the recorded
 * history of the enrollment and its class placements.
 */
export function ProgramEnrollmentPage() {
  const { organizationId = '', personId = '', enrollmentId = '' } = useParams();
  const { client, scopeKey, session } = useScopedSdk();
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  // Same key as the person record, so opening from it reuses the read.
  const record = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:person:${personId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}',
          { signal, headers, params: { path: { organizationId, personId } } },
        ),
      ),
  );
  const person = record.data;
  const enrollment = person?.programEnrollments.find(
    (item) => item.enrollmentId === enrollmentId,
  );
  const placements = (person?.classEnrollments ?? []).filter(
    (item) => item.enrollmentId === enrollmentId,
  );
  const deployment = useDeploymentProgram(enrollment?.deploymentId);
  const capabilities = session?.workspace.capabilities ?? [];
  const manages = capabilities.includes('write_enrollment');
  const reconciles = manages || capabilities.includes('write_gradebook');
  const outcomes = useLearnerOutcomes(personId, placements, reconciles);
  const outcomeOptions = outcomes.data ?? [];
  const programName = enrollment?.deploymentName ?? 'Program enrollment';
  const learner = person ? personName(person) : 'Learner';
  const personHref = personRecordHref(organizationId, personId);

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        title={programName}
        subtitle={`${learner} · Program enrollment`}
        breadcrumbs={
          <nav aria-label="Breadcrumb">
            <Link to={`/organizations/${organizationId}/people`}>
              People and access
            </Link>
            <span aria-hidden="true"> / </span>
            <Link to={`${personHref}?section=learning`}>{learner}</Link>
            <span aria-hidden="true"> / </span>
            <span aria-current="page">{programName}</span>
          </nav>
        }
        actions={
          enrollment ? (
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
          ) : undefined
        }
      />
      <QueryState
        state={queryView(record, 'Loading program enrollment.')}
        onRetry={() => void record.refetch()}
      >
        {!enrollment ? (
          <Notice tone="attention">
            This program enrollment is not on {learner}&apos;s record, or you do
            not have access to it.
          </Notice>
        ) : (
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
                  {
                    href: `/registrar?learnerId=${encodeURIComponent(personId)}`,
                    label: 'Grades, transcripts and academic records',
                  },
                ]}
              />
            </Panel>
            <EnrollmentRequirementsPanel
              enrollmentId={enrollmentId}
              offeringVersionId={deployment.data?.offeringVersionId}
              {...(manages
                ? {
                    actions: ({ assignment, title, refresh }) => (
                      <AssignmentActions
                        assignmentId={assignment.assignmentId}
                        state={assignment.state}
                        title={title}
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
        )}
      </QueryState>
    </PageFrame>
  );
}
