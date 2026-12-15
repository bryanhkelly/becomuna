import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from '../components/mutation-notice.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDateTime as dateTime } from '../lib/format.js';
import {
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  Panel,
  StatusBadge,
} from '@becomuna/brentwood';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ReportingLinks } from '../components/reporting-links.js';
import { requestId, unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { SupervisionLearnerPresence } from '../components/supervision-learner-presence.js';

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
  const { client, headers } = useScopedSdk();
  const [pending, setPending] = useState<'check_in' | 'check_out'>();
  const mutation = useSdkMutation<string>();
  const attempts = useRef(
    new Map<string, { eventId: string; requestId: string }>(),
  );
  const busy = useRef(false);

  async function recordDuty(action: 'check_in' | 'check_out') {
    if (busy.current) return;
    busy.current = true;
    setPending(action);
    const intent = JSON.stringify([supervisionStaffId, action]);
    const command = attempts.current.get(intent) ?? {
      eventId: requestId(),
      requestId: requestId(),
    };
    attempts.current.set(intent, command);
    try {
      await mutation.execute(
        async () => {
          const result = unwrap(
            await client.POST(
              '/api/v1/supervision-assignments/{supervisionStaffId}/duty',
              {
                headers,
                params: { path: { supervisionStaffId } },
                body: { ...command, action },
              },
            ),
          );
          return `${result.action} receipt ${result.eventId}`;
        },
        {
          onAccepted: () => {
            attempts.current.delete(intent);
          },
        },
      );
    } finally {
      busy.current = false;
      setPending(undefined);
    }
  }

  return (
    <li>
      <StatusBadge>{role}</StatusBadge>
      <strong>{spaceName}</strong>
      <span>{dateTime(startsAt)}</span>
      <small>Through {dateTime(endsAt)}</small>
      <small>{releasedAt ? 'Released assignment' : 'Active assignment'}</small>
      <div className="action-row">
        <Button
          type="button"
          size="sm"
          onClick={() => void recordDuty('check_in')}
          loading={pending === 'check_in'}
          disabled={Boolean(releasedAt || pending)}
        >
          Check in for duty
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void recordDuty('check_out')}
          loading={pending === 'check_out'}
          disabled={Boolean(releasedAt || pending)}
        >
          Check out of duty
        </Button>
      </div>
      {mutation.result ? <small>{mutation.result}</small> : null}
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
      />
      {!releasedAt ? (
        <SupervisionLearnerPresence blockId={blockId} />
      ) : null}
    </li>
  );
}

export function TeachingDashboardPage({
  view = 'home',
}: {
  view?: 'home' | 'classes' | 'grades' | 'sessions';
}) {
  const { client, session, headers, scopeKey } = useScopedSdk();
  const teaching = useSdkQuery(`${scopeKey}:teaching-classes`, async (signal) =>
    unwrap(
      await client.GET('/api/v1/teaching-classes', {
        headers,
        signal,
        params: { query: { limit: 50 } },
      }),
    ),
  );
  const facilitated = useSdkQuery(
    `${scopeKey}:facilitated-sessions`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/facilitated-sessions', {
          headers,
          signal,
          params: { query: { limit: 50 } },
        }),
      ),
  );
  const supervision = useSdkQuery(
    `${scopeKey}:supervision-assignments`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/supervision-assignments', {
          headers,
          signal,
          params: { query: { limit: 50 } },
        }),
      ),
  );
  const highlights = useSdkQuery(
    `${scopeKey}:teaching-dashboard-highlights`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/dashboard-highlights', {
          headers,
          signal,
        }),
      ),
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
      <div className="dashboard-grid">
        {view !== 'sessions' && (
          <Panel
            title={view === 'grades' ? 'Class gradebooks' : 'Teaching Classes'}
            description="Native Classes where this actor has accepted teaching authority."
          >
            <QueryState
              loading={
                teaching.loading ? 'Loading teaching Classes.' : undefined
              }
              error={messageOf(teaching.error)}
              onRetry={() => void teaching.refetch()}
              isEmpty={!teaching.loading && !teaching.data?.items.length}
              empty={<EmptyState title="No teaching Classes" />}
            >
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
                        /teacher|scorer|assessor/i.test(role),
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
        {(view === 'home' || view === 'sessions') && (
          <Panel
            title="Facilitated sessions"
            description="Scheduled and active runs where this actor has facilitation authority."
          >
            <QueryState
              loading={
                facilitated.loading
                  ? 'Loading facilitated sessions.'
                  : undefined
              }
              error={messageOf(facilitated.error)}
              onRetry={() => void facilitated.refetch()}
              isEmpty={!facilitated.loading && !facilitated.data?.items.length}
              empty={<EmptyState title="No facilitated sessions" />}
            >
              <ul className="workspace-list">
                {facilitated.data?.items.map((item) => (
                  <li key={item.id}>
                    <StatusBadge>{item.state}</StatusBadge>
                    <Link to={`/sessions/${item.id}`}>
                      <strong>{item.title}</strong>
                    </Link>
                    <small>{dateTime(item.startsAt)}</small>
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
            title="Room supervision"
            description="Scheduled room assignments. Duty or handoff acceptance is recorded separately."
          >
            <QueryState
              loading={
                supervision.loading
                  ? 'Loading supervision assignments.'
                  : undefined
              }
              error={messageOf(supervision.error)}
              onRetry={() => void supervision.refetch()}
              isEmpty={!supervision.loading && !supervision.data?.items.length}
              empty={<EmptyState title="No supervision assignments" />}
            >
              <ul className="workspace-list">
                {supervision.data?.items.map((item) => (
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
    </PageFrame>
  );
}
