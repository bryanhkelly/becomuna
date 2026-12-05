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
import { iterateCollection } from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import {
  orderPersonalCalendar,
  personalCalendarMonth,
} from '../lib/personal-calendar.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

function PersonalCalendarAgenda() {
  const { context } = useApiContext();
  const { session, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [source, setSource] = useState<'all' | 'learning' | 'event'>('all');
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
  const items = orderPersonalCalendar(
    (calendar.data?.items ?? []).filter(
      (item) => source === 'all' || source === item.source,
    ),
  );
  const format = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  function moveMonth(amount: number) {
    setMonth((current) => {
      const next = new Date(current.year, current.month + amount, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  }

  return (
    <>
      <div className="action-row" aria-label="Calendar month">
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
      </div>
      <Field label="Activity type">
        <Select
          value={source}
          onChange={(event) => {
            const value = event.target.value;
            if (value === 'all' || value === 'learning' || value === 'event') {
              setSource(value);
            }
          }}
        >
          <option value="all">All activities</option>
          <option value="learning">Class sessions</option>
          <option value="event">Community events</option>
        </Select>
      </Field>
      {calendar.data && !calendar.data.complete ? (
        <WorkspaceNotice tone="attention">
          This calendar range is incomplete. Additional activities may exist.
        </WorkspaceNotice>
      ) : null}
      <QueryState
        loading={calendar.loading ? 'Loading your calendar.' : undefined}
        error={
          calendar.error instanceof Error ? calendar.error.message : undefined
        }
        onRetry={() => void calendar.refetch()}
        isEmpty={!calendar.loading && items.length === 0}
        empty={<EmptyState title="No scheduled activities in this range" />}
      >
        <ul className="workspace-list">
          {items.map((item) => (
            <li key={item.id}>
              <strong>{item.title}</strong>
              <small>{item.organizationName}</small>
              <StatusBadge>{item.state}</StatusBadge>
              <small>
                {item.source === 'learning'
                  ? 'Class session'
                  : 'Community event'}
              </small>
              <time dateTime={item.startsAt}>
                {format.format(new Date(item.startsAt))}
              </time>
              <small>
                Ends{' '}
                <time dateTime={item.endsAt}>
                  {format.format(new Date(item.endsAt))}
                </time>
              </small>
              <Link
                to={item.source === 'learning' ? '/me/activity' : '/me/events'}
              >
                {item.source === 'learning' ? 'My Activity' : 'My Events'}
              </Link>
            </li>
          ))}
        </ul>
      </QueryState>
    </>
  );
}

export function PersonalCalendarPage() {
  const { session } = useSession();
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Personal account"
        title="My Calendar"
        subtitle="Your authorized Class sessions and registered community events across organizations, shown in local time."
      />
      {isPersonalContext(session) ? (
        <PersonalCalendarAgenda />
      ) : (
        <WorkspaceNotice tone="info">
          Switch to your own account context to see your calendar.
        </WorkspaceNotice>
      )}
    </PageFrame>
  );
}
