import { dailyAgenda, localDayRange } from '../lib/daily-agenda.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDateTime as dateTime } from '../lib/format.js';
import {
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  Panel,
  Notice,
  StatusBadge,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { ReportingLinks } from '../components/reporting-links.js';
import { unwrap } from '../lib/api.js';
import { useOptionalSdkQuery } from '../lib/query.js';
import { CollectionState } from '../components/collection-state.js';
import { submissionNeedsReview } from '../lib/work-queues.js';
import { iterateCollection } from '@becomuna/sdk';
import { isPersonalContext } from '../lib/personal-context.js';
import { SupervisionLearnerPresence } from '../components/supervision-learner-presence.js';
import { SupervisionDutyActions } from '../components/supervision-duty-actions.js';
import { recordPath } from '../lib/record-routes.js';

function messageOf(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}

function SupervisionAssignmentItem({
  supervisionStaffId,
  blockId,
  role,
  spaceName,
  startsAt,
  endsAt,
  releasedAt,
}: {
  supervisionStaffId: string;
  blockId: string;
  role: string;
  spaceName: string;
  startsAt: string;
  endsAt: string;
  releasedAt: string | null;
}) {
  return (
    <li>
      <StatusBadge>{role}</StatusBadge>
      <strong>{spaceName}</strong>
      <span>{dateTime(startsAt)}</span>
      <small>Through {dateTime(endsAt)}</small>
      <small>{releasedAt ? 'Released assignment' : 'Active assignment'}</small>
      <SupervisionDutyActions
        supervisionStaffId={supervisionStaffId}
        released={Boolean(releasedAt)}
      />
      {!releasedAt ? <SupervisionLearnerPresence blockId={blockId} /> : null}
    </li>
  );
}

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

  return (
    <PageFrame id="main-content" width="dashboard" tabIndex={-1}>
      <PageHeader
        eyebrow="Teaching workspace"
        title={
          view === 'classes'
            ? 'Teaching Classes'
            : view === 'grades'
              ? 'Gradebook'
              : view === 'sessions'
                ? 'Sessions and room duties'
                : `${session?.actor.givenName || 'Staff'}'s teaching day`
        }
        subtitle="Teaching, facilitation, scoring context, and room coverage assigned to the current actor."
      />
      <div className="dashboard-grid">
        {(view === 'home' || view === 'sessions') && (
          <Panel
            title={
              view === 'home'
                ? "Today's facilitated sessions"
                : 'Facilitated sessions'
            }
            description={
              view === 'home'
                ? 'Sessions assigned to you today, in local time.'
                : 'Scheduled and active runs where this actor has facilitation authority.'
            }
          >
            <QueryState
              loading={
                facilitated.loading
                  ? 'Loading facilitated sessions.'
                  : undefined
              }
              error={messageOf(facilitated.error)}
              onRetry={() => void facilitated.refetch()}
              isEmpty={
                !facilitated.loading &&
                facilitated.data?.complete === true &&
                sessionItems.length === 0
              }
              empty={
                <EmptyState
                  title={
                    view === 'home'
                      ? 'No facilitated sessions today'
                      : 'No facilitated sessions'
                  }
                />
              }
            >
              {facilitated.data?.complete === false ? (
                <Notice tone="attention">
                  Additional records may exist beyond these results.
                </Notice>
              ) : null}
              <ul className="workspace-list">
                {sessionItems.map((item) => (
                  <li key={item.id}>
                    <StatusBadge>{item.state}</StatusBadge>
                    <Link
                      to={recordPath({
                        kind: 'session',
                        occurrenceId: item.id,
                      })}
                    >
                      <strong>{item.title}</strong>
                    </Link>
                    <small>
                      {dateTime(item.startsAt)} – {dateTime(item.endsAt)}
                    </small>
                    <Link
                      to={`/teaching/classes/${item.classId}?view=schedule`}
                    >
                      Open Class schedule
                    </Link>
                  </li>
                ))}
              </ul>
            </QueryState>
          </Panel>
        )}
        {(view === 'home' || view === 'sessions') && (
          <Panel
            title={
              view === 'home' ? "Today's room supervision" : 'Room supervision'
            }
            description={
              view === 'home'
                ? 'Room assignments that overlap today, in local time.'
                : 'Scheduled room assignments. Duty or handoff acceptance is recorded separately.'
            }
          >
            <QueryState
              loading={
                supervision.loading
                  ? 'Loading supervision assignments.'
                  : undefined
              }
              error={messageOf(supervision.error)}
              onRetry={() => void supervision.refetch()}
              isEmpty={
                !supervision.loading &&
                supervision.data?.complete === true &&
                dutyItems.length === 0
              }
              empty={
                <EmptyState
                  title={
                    view === 'home'
                      ? 'No supervision assignments today'
                      : 'No supervision assignments'
                  }
                />
              }
            >
              {supervision.data?.complete === false ? (
                <Notice tone="attention">
                  Additional records may exist beyond these results.
                </Notice>
              ) : null}
              <ul className="workspace-list">
                {dutyItems.map((item) => (
                  <SupervisionAssignmentItem
                    key={item.id}
                    supervisionStaffId={item.id}
                    blockId={item.blockId}
                    role={item.role}
                    spaceName={item.spaceName}
                    startsAt={item.startsAt}
                    endsAt={item.endsAt}
                    releasedAt={item.releasedAt}
                  />
                ))}
              </ul>
            </QueryState>
          </Panel>
        )}
        {(view === 'home' || view === 'grades') &&
        session?.workspace.roles.some((role) =>
          /teacher|instructor|educator/i.test(role),
        ) ? (
          <Panel
            title="Grading queue"
            description="Submitted work and grades ready to release in your authorized Classes."
          >
            <CollectionState
              query={teaching}
              itemCount={teaching.data?.items.length ?? 0}
              loadingLabel="Loading teaching Classes."
              emptyLabel="No teaching Classes"
              incompleteLabel="Additional teaching Classes may exist."
            >
              {teaching.data?.items.slice(0, 10).map((item) => (
                <Panel key={item.id} title={item.title}>
                  <ClassReviewQueue classId={item.id} />
                </Panel>
              ))}
              {(teaching.data?.items.length ?? 0) > 10 ? (
                <Notice tone="attention">
                  Showing the first 10 Classes. Open other Class assignment
                  workspaces below.
                </Notice>
              ) : null}
            </CollectionState>
          </Panel>
        ) : null}
        {view !== 'sessions' && (
          <Panel
            title={view === 'grades' ? 'Class gradebooks' : 'Teaching Classes'}
            description="Classes you teach."
          >
            <QueryState
              loading={
                teaching.loading ? 'Loading teaching Classes.' : undefined
              }
              error={messageOf(teaching.error)}
              onRetry={() => void teaching.refetch()}
              isEmpty={
                !teaching.loading &&
                teaching.data?.complete === true &&
                teaching.data.items.length === 0
              }
              empty={<EmptyState title="No teaching Classes" />}
            >
              {teaching.data?.complete === false ? (
                <Notice tone="attention">
                  Additional records may exist beyond these results.
                </Notice>
              ) : null}
              <ul className="workspace-list">
                {teaching.data?.items.map((item) => (
                  <li key={item.id}>
                    <StatusBadge>{item.state}</StatusBadge>
                    <Link
                      to={`/teaching/classes/${item.id}${view === 'grades' ? '?view=grades' : ''}`}
                    >
                      <strong>{item.title}</strong>
                    </Link>
                    <small>{item.deliveryMode}</small>
                    <div className="action-row">
                      {session?.workspace.roles.some((role) =>
                        /teacher|instructor|educator/i.test(role),
                      ) ? (
                        <Link
                          to={`/teaching/classes/${item.id}?view=assignments`}
                        >
                          Assignments and submissions
                        </Link>
                      ) : null}
                      {session?.workspace.roles.some((role) =>
                        /teacher|instructor|grader|scorer|assessor/i.test(role),
                      ) ? (
                        <Link to={`/teaching/classes/${item.id}?view=grades`}>
                          Gradebook
                        </Link>
                      ) : null}
                      <Link to={`/teaching/classes/${item.id}?view=roster`}>
                        Roster
                      </Link>
                      <Link to={`/teaching/classes/${item.id}?view=schedule`}>
                        Schedule
                      </Link>
                    </div>
                    <small>
                      {item.startsAt
                        ? dateTime(item.startsAt)
                        : 'No start time'}
                    </small>
                  </li>
                ))}
              </ul>
            </QueryState>
          </Panel>
        )}
        {view === 'home' && (
          <Panel
            title="Authorized highlights"
            description="Real workspace highlights returned for the current staff context."
          >
            <QueryState
              loading={highlights.loading ? 'Loading highlights.' : undefined}
              error={messageOf(highlights.error)}
              onRetry={() => void highlights.refetch()}
              isEmpty={!highlights.loading && !highlights.data?.items.length}
              empty={<EmptyState title="No current highlights" />}
            >
              <ul className="workspace-list">
                {highlights.data?.items.map((item) => (
                  <li key={item.id}>
                    <strong>{item.title}</strong>
                    {item.link ? <a href={item.link}>Open highlight</a> : null}
                  </li>
                ))}
              </ul>
            </QueryState>
          </Panel>
        )}
      </div>
      {view === 'home' ? (
        <Link to="/facilitation">View all sessions and room duties</Link>
      ) : null}
      {isPersonalContext(session) ? (
        <Panel
          title="Professional profile"
          description="Maintain your biography and areas of expertise for approved institutional use."
        >
          <Link to="/me/professional-profile">
            Manage my professional profile
          </Link>
        </Panel>
      ) : null}
      <ReportingLinks
        reportKeys={[
          'teaching-assignments',
          'instructor-review',
          'facilitated-sessions',
          'facilitator-period',
          'supervision-duties',
        ]}
      />
    </PageFrame>
  );
}
