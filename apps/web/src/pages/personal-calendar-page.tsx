import {
  PersonalCalendarPage as PersonalCalendarView,
  type PersonalCalendarSource,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useState } from 'react';
import { calendarFeedAddress } from '../components/calendar-feed-panel.js';
import { useGuardedNavigate } from '../components/unsaved-changes-guard.js';
import { unwrap } from '../lib/api.js';
import {
  calendarOccurrence,
  downloadCalendar,
} from '../lib/calendar-download.js';
import { calendarSources } from '../lib/calendar-sources.js';
import { webConfiguration } from '../lib/config.js';
import { formatDateTime } from '../lib/format.js';
import { commandState, queryView } from '../lib/page-state.js';
import {
  accountCalendarEntry,
  dateFromKey,
  localDateKey,
  monthCalendarGrid,
  orderPersonalCalendar,
  personalCalendarMonth,
  personalCalendarWeek,
} from '../lib/personal-calendar.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

export function PersonalCalendarPage() {
  const { session } = useSession();
  const workspaceCalendar =
    Boolean(session?.workspace.organizationId) &&
    calendarSources(
      session?.workspace.capabilities ?? [],
      session?.workspace.roles ?? [],
    ).length > 0;
  return isPersonalContext(session) ? (
    <PersonalCalendar workspaceCalendar={workspaceCalendar} />
  ) : (
    <PersonalCalendarView
      frameId="main-content"
      personalContext={false}
      {...(workspaceCalendar ? { workspaceCalendarHref: '/calendar' } : {})}
      {...withheldCalendar}
    />
  );
}

const noop = () => {};

/** Required calendar props for the view that withholds the calendar. */
const withheldCalendar = {
  view: 'month',
  onViewChange: noop,
  rangeLabel: '',
  onPrevious: noop,
  onNext: noop,
  onCurrent: noop,
  onRefresh: noop,
  canDownload: false,
  onDownload: noop,
  source: 'all',
  onSourceChange: noop,
  weekdays: [],
  monthCells: [],
  weekDays: [],
  entries: [],
  selectedDate: '',
  onDateChange: noop,
  calendar: { kind: 'ready' },
  feed: {
    loading: false,
    active: false,
    create: { kind: 'idle' },
    revoke: { kind: 'idle' },
  },
  onCreateFeed: noop,
  onCopyFeedAddress: noop,
  onTurnOffFeed: noop,
} as const;

function PersonalCalendar({
  workspaceCalendar,
}: {
  workspaceCalendar: boolean;
}) {
  const { client, session, scopeKey } = useScopedSdk();
  const [view, setView] = useState<'month' | 'week'>('month');
  const [source, setSource] = useState<PersonalCalendarSource>('all');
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

  const feed = useSdkQuery(`${scopeKey}:calendar-feed`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/calendar/feed', { signal })),
  );
  const create = useSdkMutation<{ createdAt: string; path: string }>();
  const revoke = useSdkMutation<unknown>();
  const address = create.result
    ? calendarFeedAddress(create.result.path, webConfiguration.apiBaseUrl)
    : undefined;
  const createState = commandState(create, 'Subscription address created.');
  const revokeState = commandState(revoke, 'Subscription address turned off.');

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

  return (
    <PersonalCalendarView
      frameId="main-content"
      personalContext
      newAppointmentHref="/me/calendar/events/new"
      {...(workspaceCalendar ? { workspaceCalendarHref: '/calendar' } : {})}
      view={view}
      onViewChange={setView}
      rangeLabel={range.label}
      onPrevious={() => move(-1)}
      onNext={() => move(1)}
      onCurrent={() => setSelectedDate(localDateKey(new Date()))}
      onRefresh={() => void calendar.refetch()}
      canDownload={Boolean(calendar.data && calendar.data.items.length > 0)}
      onDownload={() => {
        const seen = new Set<string>();
        downloadCalendar(
          `my-calendar-${view}-${localDateKey(new Date(range.startsAt))}.ics`,
          orderPersonalCalendar(calendar.data?.items ?? [])
            .filter((item) => !seen.has(item.id) && seen.add(item.id))
            .slice(0, 500)
            .map(calendarOccurrence),
        );
      }}
      source={source}
      onSourceChange={setSource}
      weekdays={grid.weekdays}
      monthCells={grid.cells}
      weekDays={week.days}
      entries={entries}
      selectedDate={selectedDate}
      onDateChange={setSelectedDate}
      onEntryOpen={(entry) => {
        if (entry.recordHref) void navigate(entry.recordHref);
      }}
      calendar={queryView(
        calendar,
        'Loading your account calendar.',
        'The collection could not be loaded.',
      )}
      incomplete={calendar.data?.complete === false}
      onRetry={() => void calendar.refetch().catch(() => undefined)}
      feed={{
        loading: feed.loading,
        ...(feed.error instanceof Error ? { error: feed.error.message } : {}),
        active: feed.data?.active === true,
        ...(feed.data?.createdAt
          ? { createdLabel: formatDateTime(feed.data.createdAt) }
          : {}),
        ...(address ? { address } : {}),
        create:
          createState.kind === 'failed' && create.error instanceof Error
            ? { kind: 'failed', detail: create.error.message }
            : createState,
        revoke:
          revokeState.kind === 'failed' && revoke.error instanceof Error
            ? { kind: 'failed', detail: revoke.error.message }
            : revokeState,
      }}
      onCreateFeed={() =>
        void create.execute(
          async () => unwrap(await client.POST('/api/v1/me/calendar/feed', {})),
          { intent: 'calendar-feed:create', refresh: [feed.refetch] },
        )
      }
      onCopyFeedAddress={(value) => void navigator.clipboard?.writeText(value)}
      onTurnOffFeed={() =>
        void revoke.execute(
          async () =>
            unwrap(await client.DELETE('/api/v1/me/calendar/feed', {})),
          {
            intent: 'calendar-feed:revoke',
            refresh: [feed.refetch],
            onAccepted: () => create.reset(),
          },
        )
      }
    />
  );
}
