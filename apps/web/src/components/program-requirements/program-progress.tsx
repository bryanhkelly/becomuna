import {
  DisclosureSection,
  EmptyState,
  QueryState,
  Stack,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { useEnrollmentPlacements } from '../../lib/enrollment-queries.js';
import {
  programEnrollmentGroups,
  type ProgramEnrollmentGroup,
} from '../../lib/enrollment-lifecycle.js';
import { useDeploymentProgram } from '../../lib/learning-requirement-queries.js';
import { collectPersonalClassPlacements } from '../../lib/learner-data.js';
import { queryView } from '../../lib/page-state.js';
import { useOptionalSdkQuery } from '../../lib/query.js';
import { recordPath } from '../../lib/record-routes.js';
import { useUrlChoice } from '../../lib/url-state.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { RecordLinks } from '../person-record-links.js';
import { EnrollmentHistoryPanel } from './enrollment-history-panel.js';
import { EnrollmentRequirementsPanel } from './enrollment-requirements-panel.js';

const familySections = ['overview', 'programs'] as const;

/**
 * Program progress on the Family hub: an expandable section, opened from the
 * address (`/family?section=programs`) so links and Back reach it directly.
 * It reads only while open.
 */
export function FamilyProgramProgress() {
  const [section, setSection] = useUrlChoice(
    'section',
    familySections,
    'overview',
  );
  const open = section === 'programs';
  return (
    <DisclosureSection
      id="program-progress"
      title="Program progress"
      headingLevel="h2"
      open={open}
      onOpenChange={(next) => setSection(next ? 'programs' : 'overview')}
    >
      {open ? <ProgramProgress family /> : null}
    </DisclosureSection>
  );
}

/**
 * A learner's, or a guardian's, program progress: each program enrollment's
 * requirements and its recorded history. Read only; registrars record
 * outcomes, waivers and changes from the learner's person record.
 */
export function ProgramProgress({ family = false }: { family?: boolean }) {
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
  return (
    <QueryState
      state={queryView(placements, 'Loading program enrollments.')}
      onRetry={() => void placements.refetch()}
    >
      {groups.length ? (
        <Stack gap="relaxed">
          {groups.map((group) => (
            <EnrollmentProgress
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
  );
}

function EnrollmentProgress({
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
