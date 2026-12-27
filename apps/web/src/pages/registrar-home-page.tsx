import {
  AgendaList,
  DashboardPanel,
  DashboardPreviewList,
  EmptyState,
  Link,
  Stack,
} from '@becomuna/brentwood';
import { RegistrarDashboardPage as RegistrarDashboardView } from '@becomuna/brentwood/pages';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useState } from 'react';
import {
  HomeHighlights,
  HomeReadNotice,
  HomeRecentPages,
  ViewReporting,
} from '../components/home-panels.js';
import { useGuardedNavigate } from '../components/unsaved-changes-guard.js';
import {
  useRegistrarAdmissionQueue,
  type RegistrarApplication,
} from '../lib/admission-queries.js';
import { admissionStatus } from '../lib/admission-workflow.js';
import { unwrap } from '../lib/api.js';
import { queryFailure } from '../lib/collection-view.js';
import { formatDateTime } from '../lib/format.js';
import {
  homeReads,
  scheduleEntries,
  type HomeTask,
} from '../lib/home-tasks.js';
import { useHomeCalendar, usePersonalTasks } from '../lib/home-work.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useOptionalSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type AbsenceNotice =
  paths['/api/v1/attendance-absence-notices']['get']['responses'][200]['content']['application/json']['items'][number];
type Excuse =
  paths['/api/v1/attendance-excuses']['get']['responses'][200]['content']['application/json']['items'][number];

/** Applications a registrar still has to decide. */
export function awaitingReview(items: readonly RegistrarApplication[]) {
  return items.filter(
    (item) =>
      ['submitted', 'under_review'].includes(item.state) && !item.decision,
  );
}

/** A count from a bounded list: exact when complete, a lower bound when not. */
export function boundedCount(count: number, complete: boolean) {
  return complete ? `${count}` : `At least ${count}`;
}

function countTask(
  id: string,
  count: number,
  complete: boolean,
  [one, many]: readonly [string, string],
  href: string,
): HomeTask[] {
  return count
    ? [
        {
          id,
          title: `${boundedCount(count, complete)} ${count === 1 && complete ? one : many}`,
          href,
        },
      ]
    : [];
}

/** A registrar's Home: what needs them, today, then applications to review. */
export function RegistrarHomePage() {
  const { client, headers, session, scopeKey, operationId } = useScopedSdk();
  const navigate = useGuardedNavigate();
  const [search, setSearch] = useState('');
  const can = (capability: string) =>
    session?.workspace.capabilities.includes(capability) === true;
  const own = Boolean(operationId) && isPersonalContext(session);
  const reviews =
    own && !session?.workspace.siteScoped && can('write_enrollment');
  const queue = useRegistrarAdmissionQueue(operationId, null, reviews);
  const attends = own && can('write_attendance');
  const notices = useOptionalSdkQuery(
    attends,
    `${scopeKey}:home-absence-notices:${operationId}`,
    (signal) =>
      iterateCollection<AbsenceNotice>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/attendance-absence-notices', {
              headers,
              signal,
              params: {
                query: {
                  operationId,
                  limit: 50,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
  const excuses = useOptionalSdkQuery(
    attends,
    `${scopeKey}:home-excuses:${operationId}`,
    (signal) =>
      iterateCollection<Excuse>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/attendance-excuses', {
              headers,
              signal,
              params: {
                query: {
                  operationId,
                  limit: 50,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
  const personal = usePersonalTasks();
  const calendar = useHomeCalendar(0, 0);
  const reads = homeReads([...personal.reads, notices, excuses, calendar]);
  const waiting = awaitingReview(queue.data?.items ?? []);
  const complete = !queue.data?.nextCursor;
  const term = search.trim().toLocaleLowerCase();
  const rows = waiting.filter((item) =>
    `${item.givenName} ${item.familyName} ${item.deploymentName}`
      .toLocaleLowerCase()
      .includes(term),
  );
  const tasks: HomeTask[] = [
    ...countTask(
      'absence-notices',
      (notices.data?.items ?? []).filter((item) => item.state === 'submitted')
        .length,
      notices.data?.complete !== false,
      ['absence notice to acknowledge', 'absence notices to acknowledge'],
      '/attendance',
    ),
    ...countTask(
      'excuses',
      (excuses.data?.items ?? []).filter(
        (item) => item.decision === 'pending' && item.reviewable,
      ).length,
      excuses.data?.complete !== false,
      ['excuse request to review', 'excuse requests to review'],
      '/attendance',
    ),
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
                value: boundedCount(waiting.length, complete),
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
