import {
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  WorkspaceNotice,
  Select,
  Field,
  StatusBadge,
} from '@becomuna/brentwood';
import {
  loadPersonalCalendar,
  type PersonalCalendarSource,
} from '@becomuna/sdk';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  calendarEventPath,
  calendarEventDestination,
  findCalendarEvent,
} from '../lib/calendar-navigation.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { MeetingLaunchButton } from '../components/meeting-launch-button.js';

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

function usePersonalCalendar() {
  const { context } = useApiContext();
  const { session, scopeKey } = useSession();
  const sources = calendarSources(
    session?.workspace.capabilities ?? [],
    session?.workspace.roles ?? [],
  );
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
  return {
    calendar,
    available: Boolean(context.organizationId && sources.length),
  };
}

export function CalendarPage() {
  const { calendar, available } = usePersonalCalendar();
  const [filter, setFilter] = useState<'upcoming' | 'all'>('upcoming');
  const [source, setSource] = useState<PersonalCalendarSource | 'all'>('all');
  const events = (calendar.data?.items ?? []).filter(
    (event) =>
      (source === 'all' || event.source === source) &&
      (filter === 'all' || Date.parse(event.endsAt) >= Date.now()),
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
      {!available ? (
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
          <Field label="Event type">
            <Select
              value={source}
              onChange={(event) => {
                const next = event.target.value;
                if (
                  next === 'all' ||
                  next === 'learning' ||
                  next === 'teaching' ||
                  next === 'conference' ||
                  next === 'supervision' ||
                  next === 'facilitation'
                )
                  setSource(next);
              }}
            >
              <option value="all">All types</option>
              <option value="learning">Learning</option>
              <option value="teaching">Teaching</option>
              <option value="conference">Conferences</option>
              <option value="supervision">Supervision</option>
              <option value="facilitation">Facilitation</option>
            </Select>
          </Field>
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
                  <StatusBadge>
                    {event.state.replaceAll('_', ' ')}
                  </StatusBadge>
                  <Link to={calendarEventPath(event)}>
                    <strong>{event.title}</strong>
                  </Link>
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
                  <Link to={calendarEventDestination(event).href}>
                    {calendarEventDestination(event).label}
                  </Link>
                </li>
              ))}
            </ul>
          </QueryState>
        </>
      )}
    </PageFrame>
  );
}

export function CalendarEventPage() {
  const { source, eventId } = useParams();
  const { calendar, available } = usePersonalCalendar();
  const event = findCalendarEvent(calendar.data?.items ?? [], source, eventId);
  const format = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'full',
    timeStyle: 'short',
  });
  const destination = event ? calendarEventDestination(event) : null;
  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <PageHeader
        eyebrow="Calendar"
        title="Event details"
        actions={
          <Button asChild variant="outline">
            <Link to="/calendar">Back to Calendar</Link>
          </Button>
        }
      />
      {!available ? (
        <EmptyState title="Event unavailable in this workspace" />
      ) : (
        <QueryState
          loading={
            calendar.loading ? 'Loading your authorized event.' : undefined
          }
          error={
            calendar.error instanceof Error ? calendar.error.message : undefined
          }
          onRetry={() => void calendar.refetch()}
          isEmpty={!calendar.loading && !event}
          empty={
            <EmptyState
              title="Event unavailable"
              description={
                calendar.data?.complete === false
                  ? 'The calendar read was incomplete. Refresh before concluding this event is absent.'
                  : 'No matching event was returned for the current account and workspace.'
              }
            />
          }
        >
          {event && destination ? (
            <section className="page-stack">
              <h2>{event.title}</h2>
              <dl>
                <dt>Type</dt>
                <dd>{event.source}</dd>
                <dt>Status</dt>
                <dd>{event.state.replaceAll('_', ' ')}</dd>
                <dt>Starts</dt>
                <dd>
                  <time dateTime={event.startsAt}>
                    {format.format(new Date(event.startsAt))}
                  </time>
                </dd>
                <dt>Ends</dt>
                <dd>
                  <time dateTime={event.endsAt}>
                    {format.format(new Date(event.endsAt))}
                  </time>
                </dd>
              </dl>
              <Button asChild>
                <Link to={destination.href}>{destination.label}</Link>
              </Button>
              {(event.source === 'learning' &&
                (event.deliveryMode === 'online_live' ||
                  event.deliveryMode === 'blended')) ||
              event.source === 'teaching' ||
              event.source === 'facilitation' ? (
                <MeetingLaunchButton
                  key={event.id}
                  occurrenceId={event.id}
                  schedule={event}
                  audience={event.source === 'learning' ? 'learner' : 'staff'}
                />
              ) : null}
            </section>
          ) : null}
        </QueryState>
      )}
    </PageFrame>
  );
}
