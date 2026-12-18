import { CollectionState } from '../components/collection-state.js';
import { formatDateTime } from '../lib/format.js';
import {
  AgendaList,
  Button,
  EmptyState,
  Notice,
  PageFrame,
  PageHeader,
  QueryState,
  Select,
  Field,
  SegmentedControl,
  RecordFacts,
} from '@becomuna/brentwood';
import {
  loadPersonalCalendar,
  type PersonalCalendarSource,
} from '@becomuna/sdk';
import { Link, useParams } from 'react-router-dom';
import { useGuardedNavigate } from '../components/unsaved-changes-guard.js';
import {
  calendarEventDestination,
  findCalendarEvent,
  workspaceCalendarEntry,
} from '../lib/calendar-navigation.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { calendarSources } from '../lib/calendar-sources.js';
import {
  workspaceCalendarOmission,
  workspaceCalendarSourceLabel,
  workspaceCalendarSummary,
  workspaceCalendarTitle,
} from '../lib/calendar-projections.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { MeetingLaunchButton } from '../components/meeting-launch-button.js';
import { useUrlChoice } from '../lib/url-state.js';

import {
  calendarRanges,
  workspaceCalendarRange,
  type CalendarRange,
} from '../lib/calendar-series.js';
const calendarSourceChoices: readonly (PersonalCalendarSource | 'all')[] = [
  'all',
  'learning',
  'teaching',
  'conference',
  'supervision',
  'facilitation',
  'due',
  'closure',
];

export { calendarSources } from '../lib/calendar-sources.js';

function usePersonalCalendar(range: CalendarRange) {
  const { context } = useApiContext();
  const { session, scopeKey } = useSession();
  const sources = calendarSources(
    session?.workspace.capabilities ?? [],
    session?.workspace.roles ?? [],
  );
  const calendar = useSdkQuery(
    `${scopeKey}:workspace-calendar:${range}:${sources.join(',')}`,
    async () => {
      if (!context.organizationId || !context.operationId || !sources.length) {
        return { items: [], complete: true };
      }
      return loadPersonalCalendar(
        {
          baseUrl: context.baseUrl.replace(/\/$/, ''),
          accessToken: () => context.accessToken || undefined,
        },
        {
          organizationId: context.organizationId,
          operationId: context.operationId,
        },
        sources,
        workspaceCalendarRange(range),
      );
    },
  );
  return {
    calendar,
    sources,
    available: Boolean(
      context.organizationId && context.operationId && sources.length,
    ),
  };
}

export function CalendarPage() {
  const [filter, setFilter] = useUrlChoice('range', calendarRanges, 'upcoming');
  const { calendar, sources, available } = usePersonalCalendar(filter);
  const { session } = useSession();
  const navigate = useGuardedNavigate();
  const [source, setSource] = useUrlChoice<PersonalCalendarSource | 'all'>(
    'type',
    calendarSourceChoices,
    'all',
  );
  const selected =
    source === 'all' || sources.includes(source) ? source : 'all';
  const events = (calendar.data?.items ?? []).filter(
    (event) =>
      (selected === 'all' || event.source === selected) &&
      (filter === 'all' || Date.parse(event.endsAt) >= Date.now()),
  );

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Workspace"
        title={workspaceCalendarTitle}
        subtitle={workspaceCalendarSummary}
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
          <SegmentedControl
            label="Calendar range"
            value={filter}
            options={[
              { value: 'upcoming', label: 'Upcoming' },
              { value: 'all', label: 'Past and upcoming' },
            ]}
            onValueChange={(value) => {
              if (value === 'upcoming' || value === 'all') setFilter(value);
            }}
          />
          {isPersonalContext(session) ? (
            <Notice tone="info">
              {workspaceCalendarOmission}{' '}
              <Link to="/me/calendar">Open My Calendar</Link>
            </Notice>
          ) : null}
          <Field label="Event type">
            <Select
              value={selected}
              onChange={(event) => {
                const next = event.target.value;
                if (
                  next === 'all' ||
                  sources.includes(next as PersonalCalendarSource)
                ) {
                  setSource(next as PersonalCalendarSource | 'all');
                }
              }}
            >
              <option value="all">All types</option>
              {sources.map((item) => (
                <option key={item} value={item}>
                  {workspaceCalendarSourceLabel(item)}
                </option>
              ))}
            </Select>
          </Field>
          <CollectionState
            query={calendar}
            itemCount={events.length}
            loadingLabel="Loading the workspace calendar."
            incompleteLabel="This calendar read is incomplete. Additional events may exist."
            emptyLabel="No events in this range"
          >
            <AgendaList
              entries={[...events]
                .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
                .map((event) =>
                  workspaceCalendarEntry(
                    event,
                    workspaceCalendarSourceLabel(event.source),
                  ),
                )}
              showDate
              headingLevel="h3"
              onEntryOpen={(entry) => {
                if (entry.recordHref) void navigate(entry.recordHref);
              }}
            />
          </CollectionState>
        </>
      )}
    </PageFrame>
  );
}

export function CalendarEventPage() {
  const { source, eventId } = useParams();
  const { calendar, available } = usePersonalCalendar('all');
  const event = findCalendarEvent(calendar.data?.items ?? [], source, eventId);
  const destination = event ? calendarEventDestination(event) : null;
  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <PageHeader
        eyebrow={workspaceCalendarTitle}
        title="Event details"
        actions={
          <Button asChild variant="outline">
            <Link to="/calendar">Back to workspace calendar</Link>
          </Button>
        }
      />
      {!available ? (
        <EmptyState title="Event unavailable in this workspace" />
      ) : (
        <QueryState
          loading={
            calendar.loading ? 'Loading this workspace event.' : undefined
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
                  : 'No matching event was returned for this workspace calendar.'
              }
            />
          }
        >
          {event && destination ? (
            <section className="page-stack">
              <h2>{event.title}</h2>
              <RecordFacts
                items={[
                  {
                    label: 'Type',
                    value: workspaceCalendarSourceLabel(event.source),
                  },
                  { label: 'Status', value: event.state.replaceAll('_', ' ') },
                  {
                    label: 'Starts',
                    value: (
                      <time dateTime={event.startsAt}>
                        {formatDateTime(event.startsAt, { dateStyle: 'full' })}
                      </time>
                    ),
                  },
                  {
                    label: 'Ends',
                    value: (
                      <time dateTime={event.endsAt}>
                        {formatDateTime(event.endsAt, { dateStyle: 'full' })}
                      </time>
                    ),
                  },
                ]}
              />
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
