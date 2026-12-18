import { CalendarFeedPanel } from '../components/calendar-feed-panel.js';
import { CollectionState } from '../components/collection-state.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  AgendaList,
  Button,
  MonthCalendar,
  PageFrame,
  SegmentedControl,
  WeekCalendar,
  PageHeader,
  Notice,
  Select,
  Field,
  Inline,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useGuardedNavigate } from '../components/unsaved-changes-guard.js';
import { unwrap } from '../lib/api.js';
import {
  calendarOccurrence,
  downloadCalendar,
} from '../lib/calendar-download.js';
import { calendarSources } from '../lib/calendar-sources.js';
import {
  accountCalendarOmission,
  accountCalendarSummary,
} from '../lib/calendar-projections.js';
import {
  accountCalendarEntry,
  dateFromKey,
  localDateKey,
  monthCalendarGrid,
  orderPersonalCalendar,
  personalCalendarMonth,
  personalCalendarWeek,
  type AccountCalendarSource,
} from '../lib/personal-calendar.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

const sourceOptions: readonly {
  value: 'all' | AccountCalendarSource;
  label: string;
}[] = [
  { value: 'all', label: 'All activities' },
  { value: 'learning', label: 'Class sessions' },
  { value: 'teaching', label: 'Teaching' },
  { value: 'conference', label: 'Conferences' },
  { value: 'supervision', label: 'Supervision duties' },
  { value: 'event', label: 'Community events' },
  { value: 'personal', label: 'Personal appointments' },
  { value: 'due', label: 'Due dates' },
  { value: 'closure', label: 'No-class days' },
  { value: 'family', label: 'Family' },
];

function PersonalCalendarAgenda() {
  const { client, session, scopeKey } = useScopedSdk();
  const [view, setView] = useState<'month' | 'week'>('month');
  const [source, setSource] = useState<'all' | AccountCalendarSource>('all');
  const [selectedDate, setSelectedDate] = useState(() =>
    localDateKey(new Date()),
  );
  const navigate = useGuardedNavigate();
  const anchor = dateFromKey(selectedDate);
  const grid = monthCalendarGrid(anchor.getFullYear(), anchor.getMonth());
  const week = personalCalendarWeek(anchor);
  const range =
    view === 'week'
      ? week
      : personalCalendarMonth(anchor.getFullYear(), anchor.getMonth());
  const calendar = useSdkQuery(
    `${scopeKey}:universal-calendar:${range.startsAt}:${range.endsAt}`,
    async (signal) => {
      if (!isPersonalContext(session)) {
        throw new Error('Restore your own account context.');
      }
      return iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/me/calendar', {
              signal,
              params: {
                query: {
                  startsAt: range.startsAt,
                  endsAt: range.endsAt,
                  limit: 99,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { signal, maxPages: 20 },
      );
    },
  );
  const entries = orderPersonalCalendar(
    (calendar.data?.items ?? []).filter(
      (item) => source === 'all' || source === item.source,
    ),
  ).map(accountCalendarEntry);

  function move(amount: number) {
    const next =
      view === 'week'
        ? new Date(
            anchor.getFullYear(),
            anchor.getMonth(),
            anchor.getDate() + amount * 7,
          )
        : new Date(anchor.getFullYear(), anchor.getMonth() + amount, 1);
    setSelectedDate(localDateKey(next));
  }
  const unit = view === 'week' ? 'week' : 'month';

  return (
    <>
      <SegmentedControl
        label="Calendar view"
        value={view}
        options={[
          { value: 'month', label: 'Month' },
          { value: 'week', label: 'Week' },
        ]}
        onValueChange={(value) => {
          if (value === 'month' || value === 'week') setView(value);
        }}
      />
      <Inline role="group" aria-label={`Calendar ${unit}`}>
        <Button
          type="button"
          variant="outline"
          data-activity-action="me.calendar.previous"
          onClick={() => move(-1)}
        >
          Previous {unit}
        </Button>
        <strong>{range.label}</strong>
        <Button
          type="button"
          variant="outline"
          data-activity-action="me.calendar.next"
          onClick={() => move(1)}
        >
          Next {unit}
        </Button>
        <Button
          type="button"
          variant="secondary"
          data-activity-action="me.calendar.today"
          onClick={() => setSelectedDate(localDateKey(new Date()))}
        >
          This {unit}
        </Button>
        <Button
          type="button"
          variant="secondary"
          data-activity-action="me.calendar.refresh"
          onClick={() => void calendar.refetch()}
        >
          Refresh
        </Button>
        <Button
          type="button"
          variant="secondary"
          data-activity-action="me.calendar.download"
          disabled={!calendar.data || calendar.data.items.length === 0}
          onClick={() => {
            const seen = new Set<string>();
            downloadCalendar(
              `my-calendar-${view}-${localDateKey(new Date(range.startsAt))}.ics`,
              orderPersonalCalendar(calendar.data?.items ?? [])
                .filter((item) => !seen.has(item.id) && seen.add(item.id))
                .slice(0, 500)
                .map(calendarOccurrence),
            );
          }}
        >
          Download {unit} (.ics)
        </Button>
      </Inline>
      <Field label="Activity type">
        <Select
          value={source}
          onChange={(event) => {
            const value = event.target.value;
            const match = sourceOptions.find(
              (option) => option.value === value,
            );
            if (match) setSource(match.value);
          }}
        >
          {sourceOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </Field>
      {view === 'week' ? (
        <WeekCalendar
          label={range.label}
          days={week.days}
          entries={entries}
          selectedDate={selectedDate}
          onDateChange={setSelectedDate}
          onEntryOpen={(entry) => {
            if (entry.recordHref) void navigate(entry.recordHref);
          }}
          presentation="time-grid"
        />
      ) : (
        <MonthCalendar
          label={range.label}
          weekdays={grid.weekdays}
          cells={grid.cells}
          entries={entries}
          selectedDate={selectedDate}
          onDateChange={setSelectedDate}
          onEntryOpen={(entry) => {
            if (entry.recordHref) void navigate(entry.recordHref);
          }}
          showSelectedAgenda
          hideHeading
        />
      )}
      <CollectionState
        query={calendar}
        itemCount={entries.length}
        loadingLabel="Loading your account calendar."
        incompleteLabel="This calendar range is incomplete. Additional activities may exist."
        emptyLabel="No scheduled activities in this range"
      >
        <AgendaList
          entries={entries}
          days={
            view === 'week'
              ? week.days
              : grid.cells.filter((cell) => cell !== null)
          }
          showDate
          headingLevel="h3"
          onEntryOpen={(entry) => {
            if (entry.recordHref) void navigate(entry.recordHref);
          }}
        />
      </CollectionState>
    </>
  );
}

export function PersonalCalendarPage() {
  const { session } = useSession();
  const workspaceCalendar =
    Boolean(session?.workspace.organizationId) &&
    calendarSources(
      session?.workspace.capabilities ?? [],
      session?.workspace.roles ?? [],
    ).length > 0;
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Personal account"
        title="My Calendar"
        subtitle={accountCalendarSummary}
        actions={
          isPersonalContext(session) ? (
            <Button asChild>
              <Link
                to="/me/calendar/events/new"
                data-activity-action="me.calendar.new-appointment"
              >
                New appointment
              </Link>
            </Button>
          ) : undefined
        }
      />
      {workspaceCalendar ? (
        <Notice tone="info">
          {accountCalendarOmission}{' '}
          <Link to="/calendar">Open the workspace calendar</Link>
        </Notice>
      ) : null}
      {isPersonalContext(session) ? (
        <>
          <PersonalCalendarAgenda />
          <CalendarFeedPanel />
        </>
      ) : (
        <Notice tone="info">
          Switch to your own account context to see My Calendar.
        </Notice>
      )}
    </PageFrame>
  );
}
