import {
  EmptyState,
  Link,
  PageFrame,
  PageHeader,
  QueryState,
  Stack,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { RecordLinks } from '../components/person-record-links.js';
import { EnrollmentHistoryPanel } from '../components/program-requirements/enrollment-history-panel.js';
import { EnrollmentRequirementsPanel } from '../components/program-requirements/enrollment-requirements-panel.js';
import { useEnrollmentPlacements } from '../lib/enrollment-queries.js';
import { useDeploymentProgram } from '../lib/learning-requirement-queries.js';
import {
  programEnrollmentGroups,
  type ProgramEnrollmentGroup,
} from '../lib/enrollment-lifecycle.js';
import { collectPersonalClassPlacements } from '../lib/learner-data.js';
import { queryView } from '../lib/page-state.js';
import { useOptionalSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/**
 * A learner's, or a guardian's, view of program progress: each program
 * enrollment's requirements and its recorded history. Read only; registrars
 * record outcomes, waivers and changes.
 */
export function ProgramProgressPage({ family = false }: { family?: boolean }) {
  const { client, context, scopeKey } = useScopedSdk();
  const placements = useEnrollmentPlacements();
  const participation = useOptionalSdkQuery(
    !family,
    `${scopeKey}:program-progress:participation`,
    (signal) =>
      collectPersonalClassPlacements({ api: context, client }, signal),
  );
  const groups = useMemo(
    () =>
      programEnrollmentGroups(
        placements.data?.items ?? [],
        new Map(
          (participation.data?.items ?? []).map((item) => [
            item.classId,
            item.title,
          ]),
        ),
      ),
    [placements.data, participation.data],
  );
  const home = family ? '/family' : '/learning';
  return (
    <PageFrame id="main-content" tabIndex={-1}>
      <PageHeader
        title="Program progress"
        subtitle={
          family
            ? 'Requirements and enrollment history for the learners you support.'
            : 'Your program requirements and enrollment history.'
        }
        breadcrumbs={
          <nav aria-label="Breadcrumb">
            <Link asChild>
              <RouterLink to={home}>
                {family ? 'Family' : 'My learning'}
              </RouterLink>
            </Link>
          </nav>
        }
      />
      <QueryState
        state={queryView(placements, 'Loading program enrollments.')}
        onRetry={() => void placements.refetch()}
      >
        {groups.length ? (
          <Stack gap="relaxed">
            {groups.map((group) => (
              <ProgramProgress
                key={group.enrollmentId}
                group={group}
                family={family}
              />
            ))}
          </Stack>
        ) : (
          <EmptyState
            title="No program enrollments"
            description={
              family
                ? 'Program requirements appear here once a learner you support is placed in a program class.'
                : 'Program requirements appear here once you are placed in a program class.'
            }
          />
        )}
      </QueryState>
    </PageFrame>
  );
}

function ProgramProgress({
  group,
  family,
}: {
  group: ProgramEnrollmentGroup;
  family: boolean;
}) {
  const deployment = useDeploymentProgram(group.deploymentId);
  const name = deployment.data?.name || 'Program enrollment';
  return (
    <Stack>
      <EnrollmentRequirementsPanel
        enrollmentId={group.enrollmentId}
        offeringVersionId={deployment.data?.offeringVersionId}
        title={`${name} requirements`}
      />
      <RecordLinks
        label={`Classes in ${name}`}
        links={group.placements.map((item) =>
          family
            ? {
                href: recordPath({
                  kind: 'class',
                  classId: item.classId,
                  view: { as: 'family-grades' },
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
      <EnrollmentHistoryPanel
        enrollmentId={group.enrollmentId}
        placements={group.placements}
      />
    </Stack>
  );
}
