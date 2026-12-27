import { Stack } from '@becomuna/brentwood';
import { GuardianDashboardPage as GuardianDashboardView } from '@becomuna/brentwood/pages';
import { iterateCollection, type paths } from '@becomuna/sdk';
import {
  HomeHighlights,
  HomeRecentPages,
  HomeTaskQueue,
  ViewReporting,
} from '../components/home-panels.js';
import { useMyAdmissionApplications } from '../lib/admission-queries.js';
import { unwrap } from '../lib/api.js';
import {
  applicationTasks,
  homeReads,
  scheduleEntries,
  type HomeTask,
} from '../lib/home-tasks.js';
import {
  useHomeCalendar,
  useHomeFieldTrips,
  usePersonalTasks,
} from '../lib/home-work.js';
import { queryFailure } from '../lib/collection-view.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type Dependent =
  paths['/api/v1/dependents']['get']['responses'][200]['content']['application/json']['items'][number];

/** A guardian's Home: what needs them, the week ahead, then their learners. */
export function FamilyHomePage() {
  const { client, session, organizationHeaders, scopeKey } = useScopedSdk();
  const dependents = useSdkQuery(`${scopeKey}:home-dependents`, (signal) =>
    iterateCollection<Dependent>(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/dependents', {
            headers: organizationHeaders,
            signal,
            params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
          }),
        ),
      { signal },
    ),
  );
  const personal = usePersonalTasks();
  const applications = useMyAdmissionApplications();
  const trips = useHomeFieldTrips();
  const calendar = useHomeCalendar(0, 7);
  const permissions: HomeTask[] = (trips.data?.items ?? [])
    .filter((trip) => trip.canDecide)
    .map((trip) => ({
      id: `trip:${trip.participantId}`,
      title: `Decide on a field trip: ${trip.title}`,
      description: `${trip.givenName} ${trip.familyName} · ${trip.destination}`,
      actionLabel: 'Review permission',
      actionAllowed: true,
      href: '/family/field-trips',
    }));
  const tasks = [
    ...applicationTasks(applications.data?.items ?? [], true),
    ...permissions,
    ...personal.tasks,
  ];
  const reads = homeReads([...personal.reads, applications, trips, calendar]);
  const upcoming = scheduleEntries(
    (calendar.data?.items ?? []).filter(
      (item) => item.source === 'family' || item.source === 'conference',
    ),
    calendar.range,
  ).slice(0, 5);
  // One person can be linked by several relationships; list each once.
  const learners = [
    ...new Map(
      (dependents.data?.items ?? []).map((item) => [item.personId, item]),
    ).values(),
  ];
  const failure = queryFailure(dependents);
  return (
    <GuardianDashboardView
      frameId="main-content"
      welcome={{
        title: `Welcome, ${session?.actor.givenName || 'there'}.`,
        context: session?.workspace.organizationName ?? '',
      }}
      state={
        failure !== undefined
          ? { kind: 'error', message: failure }
          : !dependents.data || (calendar.loading && !calendar.data)
            ? { kind: 'loading' }
            : { kind: 'ready', learner: { name: 'Your family', upcoming } }
      }
      onRetry={() => void dependents.refetch().catch(() => undefined)}
      learners={learners.map((item) => ({
        id: item.personId,
        name: `${item.givenName} ${item.familyName}`,
        href: '/family',
        upcoming: [],
      }))}
      tasks={<HomeTaskQueue tasks={tasks} {...reads} />}
      metricsAction={<ViewReporting />}
      related={
        <Stack>
          <HomeHighlights />
          <HomeRecentPages />
        </Stack>
      }
    />
  );
}
