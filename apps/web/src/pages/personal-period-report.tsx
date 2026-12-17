import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDateTime, viewerTimeZone } from '../lib/format.js';
import {
  Button,
  DirectoryTable,
  EmptyState,
  ReportChart,
  MetricCard,
  Notice,
  Panel,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import {
  accountCalendarSourceLabel,
  orderPersonalCalendar,
  personalCalendarMonth,
} from '../lib/personal-calendar.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { calendarPeriodCounts } from '../lib/reporting-measures.js';

type CalendarItem =
  paths['/api/v1/me/calendar']['get']['responses'][200]['content']['application/json']['items'][number];

export function PersonalPeriodReport() {
  const { client, session, scopeKey } = useScopedSdk();
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [compare, setCompare] = useState(false);
  const range = personalCalendarMonth(month.year, month.month);
  const previous = personalCalendarMonth(month.year, month.month - 1);
  const timezone = viewerTimeZone();
  const query = useSdkQuery(
    `${scopeKey}:report:personal-calendar:${range.startsAt}:${compare}`,
    async (signal) => {
      if (!isPersonalContext(session))
        throw new Error('Select your own account context.');
      const read = (period: typeof range) =>
        iterateCollection<CalendarItem>(
          async (cursor) =>
            unwrap(
              await client.GET('/api/v1/me/calendar', {
                signal,
                params: {
                  query: {
                    startsAt: period.startsAt,
                    endsAt: period.endsAt,
                    limit: 99,
                    ...(cursor ? { cursor } : {}),
                  },
                },
              }),
            ),
          { signal, maxPages: 10 },
        );
      const current = await read(range);
      const prior = compare
        ? await read(previous).catch(() => {
            signal.throwIfAborted();
            return undefined;
          })
        : undefined;
      return { current, prior, readAt: new Date().toISOString() };
    },
  );
  const result = query.loading || query.error ? undefined : query.data;
  const current = result
    ? calendarPeriodCounts(result.current.items, result.current.complete)
    : null;
  const prior = result?.prior
    ? calendarPeriodCounts(result.prior.items, result.prior.complete)
    : null;
  const measure = {
    id: 'personal-calendar.occurrences',
    definition:
      'Distinct Class sessions and community events overlapping the selected month. Personal appointments are omitted from this count.',
    unit: 'count' as const,
    population: 'Calendar events authorized for the actor in self context',
    aggregation: 'Count of distinct canonical event IDs in a complete read',
    scope: 'Own account across institutions',
    period: range.label,
    timeBasis: `Local calendar month in ${timezone}; end exclusive`,
    asOf: result?.readAt ?? 'Unavailable',
    source: 'GET /api/v1/me/calendar',
    verification:
      'Current authorized schedule projection, not attendance evidence',
    missingValues: 'Incomplete or duplicate reads cannot supply a count.',
    ...(compare
      ? {
          comparison:
            'Previous calendar month; independent current projection, not historical snapshot',
        }
      : {}),
  };

  function moveMonth(amount: number) {
    setMonth((value) => {
      const next = new Date(value.year, value.month + amount, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  }

  return (
    <Panel title="Personal calendar period report">
      <div className="action-row" role="group" aria-label="Reporting month">
        <Button type="button" variant="outline" onClick={() => moveMonth(-1)}>
          Previous month
        </Button>
        <strong>{range.label}</strong>
        <Button type="button" variant="outline" onClick={() => moveMonth(1)}>
          Next month
        </Button>
        <Button
          type="button"
          variant={compare ? 'secondary' : 'outline'}
          aria-pressed={compare}
          onClick={() => setCompare((value) => !value)}
        >
          Compare previous month
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => void query.refetch()}
        >
          Refresh
        </Button>
      </div>
      <p>
        Calendar month in {timezone}. Entries overlapping a boundary can appear
        in both months. These are current schedule records, not proof of
        attendance or learning hours.
      </p>
      {result && !current ? (
        <Notice tone="attention">
          The source read is incomplete or contains duplicate records. Period
          counts are unavailable.
        </Notice>
      ) : null}
      {current && current.personal > 0 ? (
        <Notice tone="info">
          Personal appointments are listed in the evidence table and omitted
          from the class and community counts.
        </Notice>
      ) : null}
      {result && compare && !prior ? (
        <Notice tone="attention">
          Prior-month comparison is unavailable. Current-month evidence remains
          independent of the comparison.
        </Notice>
      ) : null}
      {result ? (
        <>
          <div className="dashboard-grid">
            <MetricCard
              label="Calendar occurrences"
              value={current?.total ?? 'Unavailable'}
              measureContext={measure}
              {...(compare && current && prior
                ? {
                    comparison: {
                      current: current.total,
                      prior: prior.total,
                      basis: previous.label,
                      format: 'count' as const,
                    },
                  }
                : {})}
            />
            <MetricCard
              label="Class sessions"
              value={current?.learning ?? 'Unavailable'}
              measureContext={{
                ...measure,
                id: 'personal-calendar.class-sessions',
                definition:
                  'Calendar occurrences classified as Class sessions.',
              }}
            />
            <MetricCard
              label="Community events"
              value={current?.events ?? 'Unavailable'}
              measureContext={{
                ...measure,
                id: 'personal-calendar.community-events',
                definition:
                  'Calendar occurrences classified as community events. Personal appointments are excluded.',
              }}
            />
            <MetricCard
              label="Personal appointments"
              value={current?.personal ?? 'Unavailable'}
              measureContext={{
                ...measure,
                id: 'personal-calendar.personal-appointments',
                definition:
                  'Owner-calendar appointments where the actor is a participant. Omitted from the class and community counts.',
              }}
            />
          </div>
          {compare ? (
            <ReportChart
              spec={{
                kind: 'comparison',
                title: 'Calendar occurrences by month',
                description:
                  'Independent current schedule projections; months can overlap in event membership.',
                valueLabel: 'Occurrences',
                format: 'count',
                points: [
                  {
                    id: 'prior',
                    label: previous.label,
                    value: prior?.total ?? null,
                  },
                  {
                    id: 'current',
                    label: range.label,
                    value: current?.total ?? null,
                  },
                ],
              }}
              measureContext={measure}
            />
          ) : null}
        </>
      ) : null}
      <DirectoryTable
        label="Calendar occurrence evidence"
        caption="Events overlapping the selected month; source timestamps shown in local time."
        rows={orderPersonalCalendar([
          ...new Map(
            (result?.current.items ?? []).map((row) => [row.id, row]),
          ).values(),
        ])}
        rowKey={(row) => row.id}
        columns={[
          { id: 'title', title: 'Event', render: (row) => row.title },
          {
            id: 'organization',
            title: 'Organization',
            render: (row) => (
              <Link to={organizationRecordLink(row.organizationId).href}>
                {row.organizationName}
              </Link>
            ),
          },
          {
            id: 'source',
            title: 'Type',
            render: (row) => accountCalendarSourceLabel(row.source),
          },
          { id: 'state', title: 'State', render: (row) => row.state },
          {
            id: 'start',
            title: 'Starts',
            render: (row) => formatDateTime(row.startsAt),
          },
        ]}
        loading={query.loading ? 'Loading calendar report.' : false}
        {...(query.error
          ? {
              error:
                query.error instanceof Error
                  ? query.error.message
                  : 'Calendar report unavailable.',
            }
          : {})}
        onRetry={() => void query.refetch()}
        empty={<EmptyState title="No records returned" />}
      />
      <Link to="/me/calendar">Open personal calendar</Link>
    </Panel>
  );
}
