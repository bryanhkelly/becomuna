import {
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  WorkspaceNotice,
} from '@becomuna/brentwood';
import {
  loadPersonalCalendar,
  type PersonalCalendarSource,
} from '@becomuna/sdk';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

export function calendarSources(
  capabilities: readonly string[],
  roles: readonly string[],
): PersonalCalendarSource[] {
  const sources: PersonalCalendarSource[] = [];
  if (capabilities.includes('read_learner')) sources.push('learning');
  if (
    roles.some((role) =>
      /teacher|instructor|educator|facilitator|scorer|assessor|supervisor/i.test(
        role,
      ),
    )
  ) {
    sources.push('teaching', 'facilitation', 'supervision');
  }
  if (
    capabilities.includes('guardian_relationship') ||
    capabilities.includes('write_conference')
  )
    sources.push('conference');
  return sources;
}

export function CalendarPage() {
  const { context } = useApiContext();
  const { session, scopeKey } = useSession();
  const sources = calendarSources(
    session?.workspace.capabilities ?? [],
    session?.workspace.roles ?? [],
  );
  const [filter, setFilter] = useState<'upcoming' | 'all'>('upcoming');
  const calendar = useSdkQuery(
    `${scopeKey}:personal-calendar:${sources.join(',')}`,
    async () => {
      if (!context.organizationId || !sources.length) {
        return { items: [], complete: true };
      }
      return loadPersonalCalendar(
        {
          baseUrl: context.baseUrl.replace(/\/$/, ''),
          accessToken: () => context.accessToken || undefined,
        },
        {
          organizationId: context.organizationId,
          ...(context.operationId ? { operationId: context.operationId } : {}),
        },
        sources,
      );
    },
  );
  const events = (calendar.data?.items ?? []).filter(
    (event) => filter === 'all' || Date.parse(event.endsAt) >= Date.now(),
  );
  const format = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Workspace"
        title="Calendar"
        subtitle="Your authorized learning, teaching, conference and room schedules in local time."
        actions={
          <Button
            type="button"
            variant="secondary"
            onClick={() => void calendar.refetch()}
          >
            Refresh
          </Button>
        }
      />
      {!context.organizationId || !sources.length ? (
        <EmptyState
          title="No calendar sources in this workspace"
          description="Choose a workspace with learning, instructional or conference access."
        />
      ) : (
        <>
          <div className="action-row" aria-label="Calendar range">
            <Button
              type="button"
              variant={filter === 'upcoming' ? 'outline-selected' : 'outline'}
              onClick={() => setFilter('upcoming')}
            >
              Upcoming
            </Button>
            <Button
              type="button"
              variant={filter === 'all' ? 'outline-selected' : 'outline'}
              onClick={() => setFilter('all')}
            >
              All events
            </Button>
          </div>
          {calendar.data && !calendar.data.complete ? (
            <WorkspaceNotice tone="attention">
              This calendar read is incomplete. Additional events may exist.
            </WorkspaceNotice>
          ) : null}
          <QueryState
            loading={
              calendar.loading ? 'Loading your authorized calendar.' : undefined
            }
            error={
              calendar.error instanceof Error
                ? calendar.error.message
                : undefined
            }
            onRetry={() => void calendar.refetch()}
            isEmpty={!calendar.loading && events.length === 0}
            empty={<EmptyState title="No events in this range" />}
          >
            <ul className="workspace-list">
              {events.map((event) => (
                <li key={`${event.source}:${event.id}`}>
                  <span className="status-label">
                    {event.state.replaceAll('_', ' ')}
                  </span>
                  <strong>{event.title}</strong>
                  <small>{event.source}</small>
                  <time dateTime={event.startsAt}>
                    {format.format(new Date(event.startsAt))}
                  </time>
                  <small>
                    Ends{' '}
                    <time dateTime={event.endsAt}>
                      {format.format(new Date(event.endsAt))}
                    </time>
                  </small>
                  {event.source === 'facilitation' ? (
                    <Link to={`/sessions/${event.id}`}>Open session</Link>
                  ) : event.source === 'conference' ? (
                    <Link to="/conferences">Open conferences</Link>
                  ) : event.source === 'learning' ? (
                    <Link to="/learning">Open My Learning</Link>
                  ) : (
                    <Link to="/">Open teaching workspace</Link>
                  )}
                </li>
              ))}
            </ul>
          </QueryState>
        </>
      )}
    </PageFrame>
  );
}
