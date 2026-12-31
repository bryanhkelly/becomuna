import { useAddressName } from '../lib/use-address-name.js';
import {
  Button,
  Grid,
  MetricCard,
  ReportChart,
  Stack,
} from '@becomuna/brentwood';
import {
  ProgramProfilePage,
  type ProgramProfilePageProps,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ProgramGradingDefaults } from '../components/organization-grading-defaults.js';
import { CompletionPolicyPublisher } from '../components/completion-policy-publisher.js';
import {
  AddOfferingDrawer,
  OfferProgramDrawer,
} from '../components/program-offerings.js';
import { historyTab } from '../components/record-history.js';
import { RelatedRecords } from '../components/related-records.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { formatDate } from '../lib/format.js';
import { FavoriteButton } from '../components/favorite-button.js';
import { useRecentDestinationScope } from '../lib/recent-destination-scope.js';
import { useRecordRecentDestination } from '../lib/recent-destinations.js';
import {
  classEnrollment,
  classLocation,
  classSchedule,
  classStatus,
  percent,
  programAttention,
  programReadiness,
  programRecordStatus,
  type ProgramDetail,
} from '../lib/program-detail.js';
import { useProgramDeployments } from '../lib/program-offerings.js';
import { useOrganizationProgram } from '../lib/programs.js';
import { usePersonHref } from '../lib/person-names.js';
import { recordPath } from '../lib/record-routes.js';
import { useUrlChoice } from '../lib/url-state.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/** Measures with a basis; a measure without one is shown as unavailable, not zero. */
function ProgramIntelligence({ measures }: Pick<ProgramDetail, 'measures'>) {
  const seats = measures.seats
    ? percent(measures.seats.enrolled, measures.seats.capacity)
    : null;
  const completion = measures.completion
    ? percent(measures.completion.completed, measures.completion.ended)
    : null;
  const attendance = measures.attendance
    ? percent(measures.attendance.attended, measures.attendance.recorded)
    : null;
  const recent = measures.weeklyEnrollments.reduce(
    (total, week) => total + week.count,
    0,
  );
  return (
    <Stack gap="relaxed">
      <Grid columns={4}>
        <MetricCard
          label="Seats filled"
          value={seats === null ? 'Unavailable' : seats + '%'}
          hint={
            measures.seats
              ? `${measures.seats.enrolled} of ${measures.seats.capacity} seats in scheduled and running Classes`
              : 'No scheduled Class has a capacity'
          }
        />
        <MetricCard
          label="Attendance"
          value={attendance === null ? 'Unavailable' : attendance + '%'}
          hint={
            measures.attendance
              ? `${measures.attendance.attended} of ${measures.attendance.recorded} recorded attendances`
              : 'No attendance recorded, or not permitted'
          }
        />
        <MetricCard
          label="Completion"
          value={completion === null ? 'Unavailable' : completion + '%'}
          hint={
            measures.completion
              ? `${measures.completion.completed} of ${measures.completion.ended} learners in ended Classes`
              : 'No Class has ended'
          }
        />
        <MetricCard
          label="New enrollments"
          value={recent}
          hint="Last 8 weeks"
        />
      </Grid>
      <ReportChart
        headingLevel="h2"
        spec={{
          kind: 'trend',
          title: 'New enrollments by week',
          description: "Class enrollments in this program's Classes, by week.",
          valueLabel: 'Enrollments',
          format: 'count',
          points: measures.weeklyEnrollments.map((week) => ({
            id: week.weekStart,
            label: formatDate(week.weekStart, { timeZone: 'UTC' }),
            value: week.count,
          })),
        }}
      />
    </Stack>
  );
}

/** A draft program's readiness, or nothing for one that is not a draft. */
function readinessOf(program: ProgramDetail) {
  const readiness = programReadiness(program);
  return readiness ? { readiness } : {};
}

/** One of the organization's programs: offerings, Classes, learners and measures. */
export function ProgramRecordPage() {
  const { programId = '' } = useParams();
  const navigate = useNavigate();
  const { session, operationId } = useScopedSdk();
  const query = useOrganizationProgram(programId);
  const deployments = useProgramDeployments(programId);
  const [adding, setAdding] = useState(false);
  const [offered, setOffered] = useState<{
    versionId: string;
    title: string;
  } | null>(null);
  const organizationId = session?.workspace.organizationId ?? '';
  const can = (capability: string) =>
    session?.workspace.capabilities.includes(capability) === true;
  const managesOfferings = can('write_catalog') && Boolean(operationId);
  const publishesPolicies = can('write_catalog') || can('manage_organization');
  const refresh = [query.refetch, deployments.refetch];
  const [tab, setTab] = useUrlChoice<string>(
    'tab',
    [
      'overview',
      'offerings',
      'classes',
      'learners',
      'intelligence',
      'completion',
      'grading',
      'history',
    ],
    'overview',
  );
  const program = query.data;
  const personHref = usePersonHref();
  const learnerLinks = (personId: string) => {
    const href = personHref(personId);
    return href ? [{ label: 'Open record', href }] : [];
  };
  useAddressName(programId, program?.title);
  const shortcut = program
    ? { kind: 'program' as const, id: programId }
    : undefined;
  useRecordRecentDestination(useRecentDestinationScope(), shortcut);
  /** The published version of an offering, which can be offered and priced. */
  const versionOf = (offeringId: string) => {
    const offering = program?.offerings.find(
      (item) => item.offeringId === offeringId,
    );
    return offering?.versionState === 'published'
      ? offering.offeringVersionId
      : null;
  };

  const state: ProgramProfilePageProps['state'] = program
    ? {
        kind: 'ready',
        record: {
          name: program.title,
          subtitle: 'Program',
          status: programRecordStatus(program.status),
          ...(program.latestVersion?.description
            ? { description: program.latestVersion.description }
            : {}),
          facts: [
            {
              label: 'Version',
              value: program.latestVersion
                ? String(program.latestVersion.revision)
                : 'None',
            },
            { label: 'Offerings', value: String(program.offerings.length) },
            {
              label: 'Classes',
              value:
                program.classes.length >= 200
                  ? '200 or more'
                  : String(program.classes.length),
            },
          ],
          attention: programAttention(program).map((item) => ({
            ...item,
            action: {
              label: 'View Classes',
              onSelect: () => setTab('classes'),
            },
          })),
          ...readinessOf(program),
          offerings: {
            rows: program.offerings.map((offering) => ({
              id: offering.offeringId,
              name: offering.title,
              ...(deployments.data &&
              !deployments.data.byOffering.has(offering.offeringId) &&
              deployments.data.complete
                ? { detail: 'Not offered yet' }
                : {}),
              recordLinks: (
                deployments.data?.byOffering.get(offering.offeringId) ?? []
              ).map((item) => ({
                label: `Runs as ${item.name}`,
                href: recordPath({ kind: 'deployment', deploymentId: item.id }),
              })),
              ...(offering.versionState
                ? {
                    status: {
                      label: offering.versionState,
                      tone:
                        offering.versionState === 'published'
                          ? ('success' as const)
                          : ('neutral' as const),
                    },
                  }
                : {}),
              version:
                offering.revision === null
                  ? 'None'
                  : 'Version ' + String(offering.revision),
              participation: offering.status,
            })),
            description:
              "The program's offerings, and where each one runs. Open one to create its classes.",
            ...(deployments.error != null
              ? { partial: 'Where these offerings run could not be loaded.' }
              : deployments.data?.complete === false
                ? { partial: 'More places may run these offerings.' }
                : {}),
            ...(managesOfferings && program.status === 'active'
              ? {
                  actions: (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setAdding(true)}
                    >
                      Add an offering
                    </Button>
                  ),
                }
              : {}),
            rowActions: [
              {
                id: 'offer',
                label: 'Offer this program',
                allowed: (row) =>
                  managesOfferings && versionOf(row.id) !== null,
                onClick: (row) => {
                  const versionId = versionOf(row.id);
                  if (versionId) setOffered({ versionId, title: row.name });
                },
              },
              {
                id: 'prices',
                label: 'Prices',
                allowed: (row) => versionOf(row.id) !== null,
                onClick: (row) => {
                  const versionId = versionOf(row.id);
                  if (versionId)
                    void navigate(
                      `/catalog/organizations/${encodeURIComponent(organizationId)}/offering-versions/${encodeURIComponent(versionId)}/prices`,
                    );
                },
              },
            ],
          },
          classes: {
            rows: program.classes.map((item) => ({
              id: item.classId,
              name: item.title,
              status: classStatus(item.state),
              schedule: classSchedule(item),
              location: classLocation(item),
              enrollment: classEnrollment(item),
              openAllowed: true,
              href: recordPath({ kind: 'class', classId: item.classId }),
            })),
            description:
              "Classes of this program in your organization's operations.",
            ...(program.classes.length >= 200
              ? { partial: 'Showing up to 200 Classes. More may exist.' }
              : {}),
          },
          ...(program.learners
            ? {
                learners: {
                  rows: program.learners.map((learner) => ({
                    id: learner.personId + ':' + learner.classId,
                    name: learner.name,
                    className: learner.className,
                    recordLinks: learnerLinks(learner.personId),
                    enrollment:
                      learner.state === 'completed'
                        ? 'Completed'
                        : learner.state === 'pending'
                          ? 'Pending'
                          : 'Active',
                  })),
                  description:
                    'Learners enrolled in, or who completed, these Classes.',
                  ...(program.learners.length >= 500
                    ? { partial: 'Showing up to 500 learners. More may exist.' }
                    : {}),
                },
              }
            : {}),
          intelligence: <ProgramIntelligence measures={program.measures} />,
        },
      }
    : query.error != null
      ? {
          kind: 'error',
          message: requestErrorMessage(
            query.error,
            'The program could not be loaded.',
          ),
        }
      : { kind: 'loading', message: 'Loading the program.' };

  return (
    <>
      <ProgramProfilePage
        frameId="main-content"
        state={state}
        selectedTab={
          (tab === 'learners' && !program?.learners) ||
          ((tab === 'completion' || tab === 'grading') && !publishesPolicies)
            ? 'overview'
            : tab
        }
        onTabChange={setTab}
        onRetry={() => void query.refetch()}
        actions={<FavoriteButton record={shortcut} />}
        breadcrumbs={
          <>
            <Link to="/programs">Programs</Link>
            <span aria-hidden="true"> / </span>
            <span aria-current="page">{program?.title ?? 'Program'}</span>
          </>
        }
        rail={<RelatedRecords kind="program" recordId={programId} />}
        additionalTabs={[
          ...(program && publishesPolicies
            ? [
                {
                  id: 'completion',
                  label: 'Completion',
                  content: (
                    <CompletionPolicyPublisher
                      {...(program.classes[0]
                        ? { classId: program.classes[0].classId }
                        : {})}
                    />
                  ),
                },
                {
                  id: 'grading',
                  label: 'Grading',
                  content: (
                    <ProgramGradingDefaults
                      organizationId={organizationId}
                      programId={programId}
                    />
                  ),
                },
              ]
            : []),
          ...(program ? [historyTab('program', programId, tab)] : []),
        ]}
      />
      {program ? (
        <AddOfferingDrawer
          program={{
            id: programId,
            title: program.title,
            nextRevision: (program.latestVersion?.revision ?? 0) + 1,
          }}
          open={adding}
          onClose={() => setAdding(false)}
          refresh={refresh}
        />
      ) : null}
      <OfferProgramDrawer
        offering={offered}
        onClose={() => setOffered(null)}
        refresh={refresh}
      />
    </>
  );
}
