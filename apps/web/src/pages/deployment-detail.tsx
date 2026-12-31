import { codeLabel, formatDateTime } from '../lib/format.js';
import { useAddressName } from '../lib/use-address-name.js';
import { FavoriteButton } from '../components/favorite-button.js';
import { useRecentDestinationScope } from '../lib/recent-destination-scope.js';
import { useRecordRecentDestination } from '../lib/recent-destinations.js';
import { useSession } from '../lib/session.js';
import { Button, Spinner, Stack } from '@becomuna/brentwood';
import {
  DeploymentRecordPage as DeploymentRecordView,
  type DeploymentRecordPageProps,
} from '@becomuna/brentwood/pages';
import { lazy, Suspense, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { apiHeaders, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { useSdkQuery } from '../lib/query';
import { recordPath } from '../lib/record-routes.js';
import { requestStatus } from '../lib/request-status.js';
import { historyTab } from '../components/record-history.js';
import { RelatedRecords } from '../components/related-records.js';
import { ApplicationDates } from '../components/application-dates.js';
import { AdmissionRequirementsSettings } from '../components/admission-requirements.js';
import {
  AdmissionLevels,
  DeploymentSites,
} from '../components/deployment-settings.js';
import { ProgramLearnerProgress } from '../components/program-requirements/program-learner-progress.js';
import { OfferingRequirementsPanel } from '../components/program-requirements/offering-requirements-panel.js';

const ProgramEntryTab = lazy(() =>
  import('../components/program-entry-tab.js').then((module) => ({
    default: module.ProgramEntryTab,
  })),
);

export function DeploymentDetailPage() {
  const { deploymentId = '' } = useParams();
  const { context, configured, client: api } = useApiContext();
  const { scopeKey, session } = useSession();
  const may = (capability: string) =>
    session?.workspace.capabilities.includes(capability) === true;
  const [search] = useSearchParams();
  // `?view=requirements` opens the program requirements from related records.
  const [tab, setTab] = useState(search.get('view') ?? 'overview');
  const query = useSdkQuery(
    `${scopeKey}:deployment:${deploymentId}`,
    async (signal) =>
      unwrap(
        await api.GET('/api/v1/deployments/{deploymentId}', {
          signal,
          params: { path: { deploymentId } },
          headers: apiHeaders(context),
        }),
      ),
  );
  const classesHref = `/classes?deployment=${encodeURIComponent(deploymentId)}`;
  const record = query.data;
  useAddressName(deploymentId, record?.name);
  const shortcut = record
    ? { kind: 'deployment' as const, id: deploymentId }
    : undefined;
  useRecordRecentDestination(useRecentDestinationScope(), shortcut);
  const state: DeploymentRecordPageProps['state'] = !configured
    ? {
        kind: 'restricted',
        message: 'Sign in to see this site program.',
      }
    : record
      ? {
          kind: 'ready',
          record: {
            name: record.name || 'Site program',
            subtitle: 'Site program',
            status: {
              label: codeLabel(record.state || 'unknown'),
              tone: 'neutral',
            },
            facts: [
              {
                label: 'Authorization',
                value: record.authorizationState
                  ? requestStatus(record.authorizationState).label
                  : 'Not recorded',
              },
              {
                label: 'Participation',
                value: record.creditEligible ? 'Credit eligible' : 'Noncredit',
              },
              { label: 'Timezone', value: record.timezone || '-' },
              {
                label: 'Starts',
                value: formatDateTime(record.startsAt, { empty: 'Not set' }),
              },
              {
                label: 'Ends',
                value: formatDateTime(record.endsAt, { empty: 'Not set' }),
              },
            ],
            classes: {
              rows: record.classes.map((row) => ({
                id: row.id,
                name: row.title,
                status: { label: codeLabel(row.state), tone: 'neutral' },
                delivery: codeLabel(row.deliveryMode),
                capacity:
                  row.capacity == null ? 'Unbounded' : String(row.capacity),
                sessions: String(row.sessionCount),
                openAllowed: true,
                href: recordPath({ kind: 'class', classId: row.id }),
              })),
              description: 'Classes in this site program.',
              caption: 'Classes in this site program.',
              empty: {
                title: 'No Classes deployed',
                description:
                  'Create a class once the site program, curriculum and schedule are ready.',
                action: {
                  label: 'Create class',
                  href: `${classesHref}&create=1`,
                },
              },
            },
          },
        }
      : query.error != null
        ? {
            kind: 'error',
            message:
              query.error instanceof Error
                ? query.error.message
                : 'The site program could not be loaded.',
          }
        : { kind: 'loading', message: 'Loading site program.' };

  return (
    <DeploymentRecordView
      frameId="main-content"
      state={state}
      selectedTab={tab}
      onTabChange={setTab}
      onRetry={() => void query.refetch()}
      additionalTabs={[
        ...(record && (may('write_enrollment') || may('write_catalog'))
          ? [
              {
                id: 'joining',
                label: 'How people join',
                content: (
                  <Suspense fallback={<Spinner label="Loading…" />}>
                    <ProgramEntryTab
                      deploymentId={deploymentId}
                      invites={may('write_enrollment')}
                      refresh={query.refetch}
                    />
                  </Suspense>
                ),
              },
            ]
          : []),
        ...(record && may('write_catalog')
          ? [
              {
                id: 'sites',
                label: 'Sites',
                content: <DeploymentSites deploymentId={deploymentId} />,
              },
            ]
          : []),
        ...(record && may('write_enrollment')
          ? [
              {
                id: 'learner-progress',
                label: 'Learner progress',
                content: <ProgramLearnerProgress deploymentId={deploymentId} />,
              },
              {
                id: 'seats',
                label: 'Seats by grade',
                content: <AdmissionLevels deploymentId={deploymentId} />,
              },
              {
                id: 'application-questions',
                label: 'Application',
                content: (
                  <Stack>
                    {record.takesApplications && record.applicationDates ? (
                      <ApplicationDates
                        deploymentId={deploymentId}
                        dates={record.applicationDates}
                        refresh={query.refetch}
                      />
                    ) : null}
                    <AdmissionRequirementsSettings
                      deploymentId={deploymentId}
                    />
                  </Stack>
                ),
              },
            ]
          : []),
        ...(record?.offeringVersionId
          ? [
              {
                id: 'requirements',
                label: 'Requirements',
                content: (
                  <OfferingRequirementsPanel deploymentId={deploymentId} />
                ),
              },
            ]
          : []),
        ...(record ? [historyTab('deployment', deploymentId, tab)] : []),
      ]}
      actions={
        configured ? (
          <>
            <Button asChild variant="outline">
              <Link to="/programs">Programs</Link>
            </Button>
            <FavoriteButton record={shortcut} />
            <Button asChild variant="outline">
              <Link to={`/deployments/${deploymentId}/credentials`}>
                Program credentials
              </Link>
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => void query.refetch()}
            >
              Refresh
            </Button>
          </>
        ) : undefined
      }
      rail={
        configured ? (
          <RelatedRecords kind="deployment" recordId={deploymentId} />
        ) : undefined
      }
    />
  );
}
