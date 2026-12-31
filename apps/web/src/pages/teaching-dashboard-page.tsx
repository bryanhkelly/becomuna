import { useSearchParams } from 'react-router-dom';
import { useAddressNames } from '../lib/use-address-name.js';
import { dailyAgenda, localDayRange } from '../lib/daily-agenda.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { withTimeThere } from '../lib/calendar-span.js';
import { formatDateTime as dateTime } from '../lib/format.js';
import { TeachingDashboardPage as TeachingDashboardView } from '@becomuna/brentwood/pages';
import { useReportLinks } from '../components/reporting-links.js';
import { unwrap } from '../lib/api.js';
import { useOptionalSdkQuery } from '../lib/query.js';
import { recordWindow } from '../lib/window-state.js';
import { iterateCollection } from '@becomuna/sdk';
import { isPersonalContext } from '../lib/personal-context.js';
import { RequestScope } from '../components/request-scope.js';
import { SupervisionLearnerPresence } from '../components/supervision-learner-presence.js';
import { SupervisionDutyActions } from '../components/supervision-duty-actions.js';
import { HomeTaskQueue, OpenWorkQueue } from '../components/home-panels.js';
import { homeReads } from '../lib/home-tasks.js';
import { usePersonalTasks } from '../lib/home-work.js';
import { summarizeWork } from '../lib/work-items.js';
import { useWorkItems } from '../lib/work-item-queries.js';
import { recordPath } from '../lib/record-routes.js';

/** Work waiting for the person; duties have their own list on this page. */
function StaffTasks() {
  const work = useWorkItems();
  const personal = usePersonalTasks();
  return (
    <HomeTaskQueue
      tasks={[
        ...summarizeWork(work.list.items, work.list, ['room-duties']),
        ...personal.tasks,
      ]}
      action={<OpenWorkQueue />}
      {...homeReads([work, ...personal.reads])}
    />
  );
}

export function TeachingDashboardPage({
  view = 'home',
}: {
  view?: 'home' | 'classes' | 'sessions';
}) {
  const { client, session, headers, scopeKey } = useScopedSdk();
  const teaching = useOptionalSdkQuery(
    view !== 'sessions',
    `${scopeKey}:teaching-classes`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/teaching-classes', {
              headers,
              signal,
              params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );

  useAddressNames(teaching.data?.items);
  const facilitated = useOptionalSdkQuery(
    view === 'home' || view === 'sessions',
    `${scopeKey}:facilitated-sessions`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/facilitated-sessions', {
              headers,
              signal,
              params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
  const supervision = useOptionalSdkQuery(
    view === 'home' || view === 'sessions',
    `${scopeKey}:supervision-assignments`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/supervision-assignments', {
              headers,
              signal,
              params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
  const highlights = useOptionalSdkQuery(
    view === 'home',
    `${scopeKey}:teaching-dashboard-highlights`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/dashboard-highlights', {
          headers,
          signal,
        }),
      ),
  );

  const range = localDayRange(new Date());
  const sessionItems =
    view === 'home'
      ? dailyAgenda(facilitated.data?.items ?? [], range)
      : [...(facilitated.data?.items ?? [])].sort(
          (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
        );
  // The Work queue names the one duty it opens.
  const [params] = useSearchParams();
  const requestedDuty = view === 'sessions' ? params.get('duty') : null;
  const dutyItems = (
    view === 'home'
      ? dailyAgenda(supervision.data?.items ?? [], range)
      : [...(supervision.data?.items ?? [])].sort(
          (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
        )
  ).filter((item) => !requestedDuty || item.id === requestedDuty);

  const partial = (data: { complete: boolean }) =>
    data.complete
      ? undefined
      : 'Additional records may exist beyond these results.';
  const teacher = session?.workspace.roles.some((role) =>
    /teacher|instructor|educator/i.test(role),
  );
  const grader = session?.workspace.roles.some((role) =>
    /teacher|instructor|grader|scorer|assessor/i.test(role),
  );
  const relatedReports = useReportLinks([
    'teaching-assignments',
    'instructor-review',
    'facilitated-sessions',
    'facilitator-period',
    'supervision-duties',
  ]);
  const scope = view === 'home' ? 'today' : 'all';

  return (
    <TeachingDashboardView
      frameId="main-content"
      mode="instructor"
      metrics={[]}
      title={
        view === 'classes'
          ? 'My Teaching'
          : view === 'sessions'
            ? 'My Sessions'
            : `${session?.actor.givenName || 'Staff'}'s ${teacher || grader ? 'teaching day' : 'day'}`
      }
      subtitle="Your classes, sessions and room duties."
      {...(view === 'home' || view === 'sessions'
        ? {
            ...(requestedDuty
              ? {
                  notice: (
                    <RequestScope
                      requested={requestedDuty}
                      ready={Boolean(supervision.data)}
                      found={dutyItems.length > 0}
                      allHref="/facilitation"
                      allLabel="Show all sessions and duties"
                    />
                  ),
                }
              : {
                  facilitatedSessions: {
                    scope,
                    onRetry: () => void facilitated.refetch(),
                    state: recordWindow(
                      facilitated,
                      () =>
                        sessionItems.map((item) => ({
                          id: item.id,
                          title: item.title,
                          href: recordPath({
                            kind: 'session',
                            occurrenceId: item.id,
                          }),
                          status: {
                            label: item.state,
                            tone: 'neutral' as const,
                          },
                          when: withTimeThere(
                            `${dateTime(item.startsAt)} – ${dateTime(item.endsAt)}`,
                            item.startsAt,
                            item.endsAt,
                            item.timezone,
                          ),
                          scheduleHref: recordPath({
                            kind: 'class',
                            classId: item.classId,
                            view: { as: 'teaching', tab: 'schedule' },
                          }),
                        })),
                      'Facilitated sessions could not be loaded.',
                      partial,
                    ),
                  },
                }),
            supervisionDuties: {
              scope,
              onRetry: () => void supervision.refetch(),
              state: recordWindow(
                supervision,
                () =>
                  dutyItems.map((item) => ({
                    id: item.id,
                    role: item.role,
                    space: item.spaceName,
                    starts: withTimeThere(
                      dateTime(item.startsAt),
                      item.startsAt,
                      null,
                      item.timezone,
                    ),
                    through: withTimeThere(
                      dateTime(item.endsAt),
                      item.endsAt,
                      null,
                      item.timezone,
                    ),
                    assignment: item.releasedAt
                      ? 'Released assignment'
                      : 'Active assignment',
                    actions: (
                      <SupervisionDutyActions
                        supervisionStaffId={item.id}
                        released={Boolean(item.releasedAt)}
                      />
                    ),
                    ...(item.releasedAt
                      ? {}
                      : {
                          presence: (
                            <SupervisionLearnerPresence
                              blockId={item.blockId}
                            />
                          ),
                        }),
                  })),
                'Supervision assignments could not be loaded.',
                partial,
              ),
            },
          }
        : {})}
      {...(view !== 'sessions' && (view !== 'home' || teacher || grader)
        ? {
            teachingClasses: {
              onRetry: () => void teaching.refetch(),
              state: recordWindow(
                teaching,
                (data) =>
                  data.items.map((item) => ({
                    id: item.id,
                    title: item.title,
                    href: recordPath({
                      kind: 'class',
                      classId: item.id,
                      view: { as: 'teaching' },
                    }),
                    status: { label: item.state, tone: 'neutral' as const },
                    delivery: item.deliveryMode,
                    starts: item.startsAt
                      ? withTimeThere(
                          dateTime(item.startsAt),
                          item.startsAt,
                          null,
                          item.timezone,
                        )
                      : 'No start time',
                    links: [
                      ...(teacher
                        ? [
                            {
                              label: 'Assignments and submissions',
                              href: recordPath({
                                kind: 'class',
                                classId: item.id,
                                view: { as: 'teaching', tab: 'assignments' },
                              }),
                            },
                          ]
                        : []),
                      ...(grader
                        ? [
                            {
                              label: 'Gradebook',
                              href: recordPath({
                                kind: 'class',
                                classId: item.id,
                                view: { as: 'teaching', tab: 'grades' },
                              }),
                            },
                          ]
                        : []),
                      {
                        label: 'Roster',
                        href: recordPath({
                          kind: 'class',
                          classId: item.id,
                          view: { as: 'teaching', tab: 'roster' },
                        }),
                      },
                      {
                        label: 'Schedule',
                        href: recordPath({
                          kind: 'class',
                          classId: item.id,
                          view: { as: 'teaching', tab: 'schedule' },
                        }),
                      },
                    ],
                  })),
                'Teaching Classes could not be loaded.',
                partial,
              ),
            },
          }
        : {})}
      {...(view === 'home'
        ? {
            highlights: {
              onRetry: () => void highlights.refetch(),
              state: recordWindow(
                highlights,
                (data) =>
                  data.items.map((item) => ({
                    id: item.id,
                    title: item.title,
                    ...(item.link ? { href: item.link } : {}),
                  })),
                'Highlights could not be loaded.',
              ),
            },
            allSessionsHref: '/facilitation',
          }
        : {})}
      {...(isPersonalContext(session)
        ? { professionalProfileHref: '/me/professional-profile' }
        : {})}
      relatedReports={
        view === 'home'
          ? [
              { label: 'View reporting', href: '/intelligence' },
              ...relatedReports,
            ]
          : relatedReports
      }
      {...(view === 'home'
        ? {
            tasks: <StaffTasks />,
          }
        : {})}
    />
  );
}
