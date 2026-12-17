import { CollectionState } from '../components/collection-state.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  AgendaList,
  Button,
  MonthCalendar,
  PageFrame,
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
  localDateKey,
  monthCalendarGrid,
  orderPersonalCalendar,
  personalCalendarMonth,
  type AccountCalendarSource,
} from '../lib/personal-calendar.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

function PersonalCalendarAgenda() {
  const { client, session, scopeKey } = useScopedSdk();
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [source, setSource] = useState<'all' | AccountCalendarSource>('all');
  const [selectedDate, setSelectedDate] = useState(() =>
    localDateKey(new Date()),
  );
  const navigate = useGuardedNavigate();
  const grid = monthCalendarGrid(month.year, month.month);
  const range = personalCalendarMonth(month.year, month.month);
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

  function moveMonth(amount: number) {
    setMonth((current) => {
      const next = new Date(current.year, current.month + amount, 1);
      setSelectedDate(localDateKey(next));
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  }

  return (
    <>
      <Inline role="group" aria-label="Calendar month">
        <Button type="button" variant="outline" onClick={() => moveMonth(-1)}>
          Previous month
        </Button>
        <strong>{range.label}</strong>
        <Button type="button" variant="outline" onClick={() => moveMonth(1)}>
          Next month
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            const now = new Date();
            setMonth({ year: now.getFullYear(), month: now.getMonth() });
            setSelectedDate(localDateKey(now));
          }}
        >
          This month
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => void calendar.refetch()}
        >
          Refresh
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={!calendar.data || calendar.data.items.length === 0}
          onClick={() => {
            const seen = new Set<string>();
            downloadCalendar(
              `my-calendar-${range.startsAt.slice(0, 7)}.ics`,
              orderPersonalCalendar(calendar.data?.items ?? [])
                .filter((item) => !seen.has(item.id) && seen.add(item.id))
                .slice(0, 500)
                .map(calendarOccurrence),
            );
          }}
        >
          Download month (.ics)
        </Button>
      </Inline>
      <Field label="Activity type">
        <Select
          value={source}
          onChange={(event) => {
            const value = event.target.value;
            if (
              value === 'all' ||
              value === 'learning' ||
              value === 'event' ||
              value === 'personal'
            ) {
              setSource(value);
            }
          }}
        >
          <option value="all">All activities</option>
          <option value="learning">Class sessions</option>
          <option value="event">Community events</option>
          <option value="personal">Personal appointments</option>
        </Select>
      </Field>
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
      <CollectionState
        query={calendar}
        itemCount={entries.length}
        loadingLabel="Loading your account calendar."
        incompleteLabel="This calendar range is incomplete. Additional activities may exist."
        emptyLabel="No scheduled activities in this range"
      >
        <AgendaList
          entries={entries}
          days={grid.cells.filter((cell) => cell !== null)}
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
              <Link to="/me/calendar/events/new">New appointment</Link>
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
        <PersonalCalendarAgenda />
      ) : (
        <Notice tone="info">
          Switch to your own account context to see My Calendar.
        </Notice>
      )}
    </PageFrame>
  );
}
