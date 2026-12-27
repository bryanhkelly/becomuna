import {
  DashboardPanel,
  DashboardPreviewList,
  Notice,
  Stack,
} from '@becomuna/brentwood';
import { LearnerDashboardPage as LearnerDashboardView } from '@becomuna/brentwood/pages';
import {
  HomeHighlights,
  HomeReadNotice,
  HomeRecentPages,
  ViewReporting,
} from '../components/home-panels.js';
import { LearnerDailyAgenda } from '../components/learner-daily-agenda.js';
import { useGuardedNavigate } from '../components/unsaved-changes-guard.js';
import { useMyAdmissionApplications } from '../lib/admission-queries.js';
import { queryFailure } from '../lib/collection-view.js';
import { formatDateTime } from '../lib/format.js';
import { applicationTasks, homeReads } from '../lib/home-tasks.js';
import {
  useAssignmentTasks,
  useHomeFieldTrips,
  usePersonalTasks,
} from '../lib/home-work.js';
import { useMyLearningClasses } from '../lib/my-learning-queries.js';
import { readableCode } from '../lib/person-record.js';
import { useSession } from '../lib/session.js';
import { useAddressNames } from '../lib/use-address-name.js';

/** A learner's Home: what needs them, today, then their classes. */
export function LearnerHomePage() {
  const { session } = useSession();
  const navigate = useGuardedNavigate();
  const learning = useMyLearningClasses();
  useAddressNames(learning.data?.items);
  const assignments = useAssignmentTasks();
  const personal = usePersonalTasks();
  const applications = useMyAdmissionApplications();
  const trips = useHomeFieldTrips();
  const tasks = [
    ...assignments.tasks,
    ...applicationTasks(applications.data?.items ?? [], false),
    ...personal.tasks,
  ];
  const reads = homeReads([
    ...assignments.reads,
    ...personal.reads,
    applications,
    trips,
  ]);
  const failure = queryFailure(learning);
  const classes = (learning.data?.items ?? [])
    .filter((item) => item.status.category !== 'completed')
    .map((item) => ({
      id: item.id,
      title: item.title,
      description: [item.status.label, item.dates].filter(Boolean).join(' · '),
      delivery: readableCode(item.delivery),
      openAllowed: true,
      href:
        item.status.category === 'active'
          ? `${item.href}?view=curriculum`
          : item.href,
    }));
  const ownTrips = (trips.data?.items ?? []).filter(
    (item) => item.learnerId === session?.actor.personId,
  );
  const open = (list: readonly { id: string; href: string }[], id: string) => {
    const item = list.find((entry) => entry.id === id);
    if (item) void navigate(item.href);
  };
  return (
    <LearnerDashboardView
      frameId="main-content"
      welcome={{
        title: `Welcome, ${session?.actor.givenName || 'there'}.`,
        context: session?.workspace.organizationName ?? '',
      }}
      {...(reads.failed || learning.data?.complete === false
        ? {
            announcement: (
              <Stack>
                <HomeReadNotice failed={reads.failed} />
                {learning.data?.complete === false ? (
                  <Notice tone="attention">
                    You may have more classes than Home shows. My Learning lists
                    what is available.
                  </Notice>
                ) : null}
              </Stack>
            ),
          }
        : {})}
      tasks={tasks}
      onTaskOpen={(id) => open(tasks, id)}
      {...(assignments.tasks.length
        ? { tasksHref: '/learning/assignments' }
        : {})}
      agenda={<LearnerDailyAgenda />}
      highlights={
        <>
          {ownTrips.length ? (
            <DashboardPanel title="Field trips">
              <DashboardPreviewList
                items={ownTrips.map((trip) => ({
                  id: trip.participantId,
                  title: trip.title,
                  description: [
                    trip.destination,
                    trip.startsAt ? formatDateTime(trip.startsAt) : '',
                  ]
                    .filter(Boolean)
                    .join(' · '),
                  meta: readableCode(trip.participantState),
                  href: '/learning/field-trips',
                }))}
              />
            </DashboardPanel>
          ) : null}
          <HomeHighlights />
        </>
      }
      contextRail={
        <>
          <HomeRecentPages />
          <ViewReporting />
        </>
      }
      classes={classes}
      loading={learning.loading && learning.data === undefined}
      {...(failure !== undefined ? { error: failure } : {})}
      onRetry={() => void learning.refetch().catch(() => undefined)}
      onOpen={(id) => open(classes, id)}
    />
  );
}
