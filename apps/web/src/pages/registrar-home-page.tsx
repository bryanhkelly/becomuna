import {
  AgendaList,
  DashboardPanel,
  DashboardPreviewList,
  EmptyState,
  Link,
  Stack,
} from '@becomuna/brentwood';
import { RegistrarDashboardPage as RegistrarDashboardView } from '@becomuna/brentwood/pages';
import { useState } from 'react';
import {
  HomeHighlights,
  HomeReadNotice,
  HomeRecentPages,
  OpenWorkQueue,
  ViewReporting,
} from '../components/home-panels.js';
import { useGuardedNavigate } from '../components/unsaved-changes-guard.js';
import { useRegistrarAdmissionQueue } from '../lib/admission-queries.js';
import { admissionStatus, awaitingReview } from '../lib/admission-workflow.js';
import { queryFailure } from '../lib/collection-view.js';
import { formatDateTime } from '../lib/format.js';
import { homeReads, scheduleEntries } from '../lib/home-tasks.js';
import { useHomeCalendar, usePersonalTasks } from '../lib/home-work.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { summarizeWork } from '../lib/work-items.js';
import { useWorkItems } from '../lib/work-item-queries.js';
import { siteIsPartOfProgram } from '../lib/workspace-reach.js';

/** A registrar's Home: what needs them, today, then applications to review. */
export function RegistrarHomePage() {
  const { session, operationId } = useScopedSdk();
  const navigate = useGuardedNavigate();
  const [search, setSearch] = useState('');
  const can = (capability: string) =>
    session?.workspace.capabilities.includes(capability) === true;
  const own = Boolean(operationId) && isPersonalContext(session);
  const reviews =
    own && !siteIsPartOfProgram(session?.workspace) && can('write_enrollment');
  const queue = useRegistrarAdmissionQueue(operationId, null, reviews);
  const work = useWorkItems();
  const personal = usePersonalTasks();
  const calendar = useHomeCalendar(0, 0);
  const reads = homeReads([...personal.reads, work, calendar]);
  const waiting = awaitingReview(queue.data?.items ?? []);
  const complete = !queue.data?.nextCursor;
  const term = search.trim().toLocaleLowerCase();
  const rows = waiting.filter((item) =>
    `${item.givenName} ${item.familyName} ${item.deploymentName}`
      .toLocaleLowerCase()
      .includes(term),
  );
  // Applications have their own table on this page.
  const tasks = [
    ...summarizeWork(work.list.items, work.list, ['applications']),
    ...personal.tasks,
  ];
  const failure = reviews ? queryFailure(queue) : undefined;
  return (
    <RegistrarDashboardView
      frameId="main-content"
      loading={reviews && queue.loading && !queue.data}
      {...(failure !== undefined ? { error: failure } : {})}
      onRetry={() => void queue.refetch().catch(() => undefined)}
      queueActions={
        <>
          <HomeReadNotice failed={reads.failed} />
          <DashboardPreviewList
            items={tasks.map(({ id, title, description, href }) => ({
              id,
              title,
              href,
              ...(description ? { description } : {}),
            }))}
            emptyMessage={
              reads.loading
                ? 'Checking what needs you.'
                : reads.failed
                  ? 'Nothing found in the lists that loaded.'
                  : 'No other tasks need you right now.'
            }
          />
          <OpenWorkQueue />
        </>
      }
      notice={
        <DashboardPanel title="Today's schedule">
          <AgendaList
            entries={scheduleEntries(
              calendar.data?.items ?? [],
              calendar.range,
            )}
            empty={
              <EmptyState
                title={
                  calendar.error != null
                    ? 'Your schedule could not be loaded'
                    : calendar.loading && !calendar.data
                      ? "Loading today's schedule"
                      : 'Nothing scheduled today'
                }
              />
            }
          />
        </DashboardPanel>
      }
      metrics={
        queue.data
          ? [
              {
                label: 'Applications awaiting review',
                value: complete
                  ? `${waiting.length}`
                  : `At least ${waiting.length}`,
              },
            ]
          : []
      }
      metricsAction={<ViewReporting />}
      query={search}
      onQueryChange={setSearch}
      {...(term ? { onClear: () => setSearch('') } : {})}
      rows={rows.map((item) => ({
        id: item.applicationId,
        name: `${item.givenName} ${item.familyName}`,
        program: item.deploymentName,
        received: formatDateTime(item.submittedAt, { empty: 'Not recorded' }),
        status: admissionStatus(item.state).label,
        tone: admissionStatus(item.state).tone,
        openAllowed: true,
      }))}
      onOpen={(id) =>
        void navigate(`/enrollments?application=${encodeURIComponent(id)}`)
      }
      {...(complete
        ? {}
        : {
            pagination: (
              <Link href="/enrollments">
                See every application in Enrollment
              </Link>
            ),
          })}
      related={
        <Stack>
          <HomeHighlights />
          <HomeRecentPages />
        </Stack>
      }
    />
  );
}
