import { useAddressNames } from '../lib/use-address-name.js';
import { dailyAgenda, localDayRange } from '../lib/daily-agenda.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDateTime as dateTime } from '../lib/format.js';
import { TeachingDashboardPage as TeachingDashboardView } from '@becomuna/brentwood/pages';
import { Link } from 'react-router-dom';
import { useReportLinks } from '../components/reporting-links.js';
import { unwrap } from '../lib/api.js';
import { useOptionalSdkQuery } from '../lib/query.js';
import { CollectionState } from '../components/collection-state.js';
import { recordWindow } from '../lib/window-state.js';
import { submissionNeedsReview } from '../lib/work-queues.js';
import { iterateCollection } from '@becomuna/sdk';
import { isPersonalContext } from '../lib/personal-context.js';
import { SupervisionLearnerPresence } from '../components/supervision-learner-presence.js';
import { SupervisionDutyActions } from '../components/supervision-duty-actions.js';
import { HomeTaskQueue } from '../components/home-panels.js';
import { homeReads } from '../lib/home-tasks.js';
import { usePersonalTasks } from '../lib/home-work.js';
import { recordPath } from '../lib/record-routes.js';

function ClassReviewQueue({ classId }: { classId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const submissions = useOptionalSdkQuery(
    true,
    `${scopeKey}:staff-class:${classId}:submissions`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/submissions', {
              headers,
              signal,
              params: {
                path: { classId },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
  const outstanding = (submissions.data?.items ?? []).filter((item) =>
    submissionNeedsReview(item),
  );
  return (
    <CollectionState
      query={submissions}
      itemCount={outstanding.length}
      loadingLabel="Checking submissions."
      emptyLabel="No submissions awaiting review or release"
      incompleteLabel="More submissions may exist; this is not a complete queue."
    >
      <ul className="workspace-list">
        {outstanding.map((item) => (
          <li key={item.id}>
            <Link
              to={`/teaching/classes/${classId}?view=assignments&submission=${encodeURIComponent(item.id)}`}
            >
              {submissionNeedsReview(item) === 'release'
                ? 'Release grade'
                : 'Review submission'}
              : {item.assignmentTitle}
            </Link>
            <small>
              {item.givenName} {item.familyName}
            </small>
          </li>
        ))}
      </ul>
    </CollectionState>
  );
}

export function TeachingDashboardPage({
  view = 'home',
}: {
  view?: 'home' | 'classes' | 'grades' | 'sessions';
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
  const dutyItems =
    view === 'home'
      ? dailyAgenda(supervision.data?.items ?? [], range)
      : [...(supervision.data?.items ?? [])].sort(
          (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
        );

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
  const personal = usePersonalTasks();
  const scope = view === 'home' ? 'today' : 'all';

  return (
    <TeachingDashboardView
      frameId="main-content"
      mode="instructor"
      metrics={[]}
      title={
        view === 'classes'
          ? 'My Teaching'
          : view === 'grades'
            ? 'Gradebook'
            : view === 'sessions'
              ? 'My Sessions'
              : `${session?.actor.givenName || 'Staff'}'s ${teacher || grader ? 'teaching day' : 'day'}`
      }
      subtitle="Your classes, sessions and room duties."
      {...(view === 'home' || view === 'sessions'
        ? {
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
                    status: { label: item.state, tone: 'neutral' as const },
                    when: `${dateTime(item.startsAt)} – ${dateTime(item.endsAt)}`,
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
                    starts: dateTime(item.startsAt),
                    through: dateTime(item.endsAt),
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
      {...((view === 'home' || view === 'grades') && teacher
        ? {
            gradingQueue: {
              onRetry: () => void teaching.refetch(),
              state: recordWindow(
                teaching,
                (data) =>
                  data.items.slice(0, 10).map((item) => ({
                    id: item.id,
                    title: item.title,
                    queue: <ClassReviewQueue classId={item.id} />,
                  })),
                'Teaching Classes could not be loaded.',
                (data) =>
                  data.complete
                    ? undefined
                    : 'Additional teaching Classes may exist.',
              ),
              ...((teaching.data?.items.length ?? 0) > 10
                ? {
                    truncated:
                      'Showing the first 10 Classes. Open other Class assignment workspaces below.',
                  }
                : {}),
            },
          }
        : {})}
      {...(view !== 'sessions' && (view !== 'home' || teacher || grader)
        ? {
            teachingClasses: {
              presentation:
                view === 'grades'
                  ? ('gradebooks' as const)
                  : ('classes' as const),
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
                      view:
                        view === 'grades'
                          ? { as: 'teaching', tab: 'grades' }
                          : { as: 'teaching' },
                    }),
                    status: { label: item.state, tone: 'neutral' as const },
                    delivery: item.deliveryMode,
                    starts: item.startsAt
                      ? dateTime(item.startsAt)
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
            tasks: (
              <HomeTaskQueue
                tasks={personal.tasks}
                {...homeReads(personal.reads)}
              />
            ),
          }
        : {})}
    />
  );
}
