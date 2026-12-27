import { Stack } from '@becomuna/brentwood';
import { GuardianDashboardPage as GuardianDashboardView } from '@becomuna/brentwood/pages';
import {
  HomeHighlights,
  HomeRecentPages,
  HomeTaskQueue,
  ViewReporting,
} from '../components/home-panels.js';
import { useMyAdmissionApplications } from '../lib/admission-queries.js';
import { familyChildren, familyPath } from '../lib/family.js';
import { useDependents } from '../lib/family-queries.js';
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
import { useSession } from '../lib/session.js';

/** A guardian's Home: what needs them, the week ahead, then their learners. */
export function FamilyHomePage() {
  const { session } = useSession();
  const dependents = useDependents();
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
      href: familyPath(trip.learnerId, 'field-trips'),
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
  const learners = familyChildren(dependents.data?.items ?? []);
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
        name: item.name,
        href: familyPath(item.personId),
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
