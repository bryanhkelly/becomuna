import { Stack } from '@becomuna/brentwood';
import { GuardianDashboardPage as GuardianDashboardView } from '@becomuna/brentwood/pages';
import {
  HomeHighlights,
  HomeRecentPages,
  HomeTaskQueue,
  OpenWorkQueue,
  ViewReporting,
} from '../components/home-panels.js';
import { familyChildren, familyPath } from '../lib/family.js';
import { useDependents } from '../lib/family-queries.js';
import { homeReads, scheduleEntries } from '../lib/home-tasks.js';
import { useHomeCalendar, usePersonalTasks } from '../lib/home-work.js';
import { queryFailure } from '../lib/collection-view.js';
import { useSession } from '../lib/session.js';
import { homeTask } from '../lib/work-items.js';
import { useWorkItems } from '../lib/work-item-queries.js';

/** A guardian's Home: what needs them, the week ahead, then their learners. */
export function FamilyHomePage() {
  const { session } = useSession();
  const dependents = useDependents();
  const personal = usePersonalTasks();
  const work = useWorkItems();
  const calendar = useHomeCalendar(0, 7);
  const tasks = [...work.list.items.map(homeTask), ...personal.tasks];
  const reads = homeReads([...personal.reads, work, calendar]);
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
      tasks={
        <HomeTaskQueue tasks={tasks} action={<OpenWorkQueue />} {...reads} />
      }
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
