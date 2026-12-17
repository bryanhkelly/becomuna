import { CalendarAgenda } from '../components/calendar-agenda.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  PageFrame,
  PageHeader,
  Notice,
  Select,
  Field,
  Inline,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import {
  accountCalendarDestination,
  accountCalendarSourceLabel,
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

  function moveMonth(amount: number) {
    setMonth((current) => {
      const next = new Date(current.year, current.month + amount, 1);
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
      <CalendarAgenda
        query={calendar}
        items={items.map((item) => {
          const destination = accountCalendarDestination(item);
          return {
            id: item.id,
            title: item.title,
            titleHref: destination.href,
            ...(item.organizationName
              ? {
                  organization: item.organizationName,
                  organizationHref: organizationRecordLink(item.organizationId)
                    .href,
                }
              : {}),
            state: item.state,
            source: accountCalendarSourceLabel(item.source),
            startsAt: item.startsAt,
            endsAt: item.endsAt,
            destination,
          };
        })}
        loadingLabel="Loading your calendar."
        incompleteLabel="This calendar range is incomplete. Additional activities may exist."
        emptyLabel="No scheduled activities in this range"
      />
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
        subtitle="Your authorized Class sessions, registered community events, and personal appointments, shown in local time."
      />
      {isPersonalContext(session) ? (
        <PersonalCalendarAgenda />
      ) : (
        <Notice tone="info">
          Switch to your own account context to see your calendar.
        </Notice>
      )}
    </PageFrame>
  );
}
