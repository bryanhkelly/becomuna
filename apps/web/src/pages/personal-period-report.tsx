import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDateTime, viewerTimeZone } from '../lib/format.js';
import { PersonalPeriodSummaryPage as PersonalPeriodSummaryView } from '@becomuna/brentwood/pages';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { queryView } from '../lib/page-state.js';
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
    <PersonalPeriodSummaryView
      periodLabel={range.label}
      previousPeriodLabel={previous.label}
      timezone={timezone}
      onPreviousMonth={() => moveMonth(-1)}
      onNextMonth={() => moveMonth(1)}
      compare={compare}
      onCompareChange={setCompare}
      calendar={queryView(
        { ...query, data: result },
        'Loading calendar report.',
        'Calendar report unavailable.',
      )}
      onRefresh={() => void query.refetch()}
      {...(result
        ? {
            summary: {
              counts: current,
              ...(compare ? { prior } : {}),
              measure,
            },
          }
        : {})}
      entries={orderPersonalCalendar([
        ...new Map(
          (result?.current.items ?? []).map((row) => [row.id, row]),
        ).values(),
      ]).map((row) => ({
        id: row.id,
        title: row.title,
        ...(row.organizationName ? { organization: row.organizationName } : {}),
        ...(row.organizationId
          ? {
              organizationHref: organizationRecordLink(row.organizationId).href,
            }
          : {}),
        type: accountCalendarSourceLabel(row.source),
        state: row.state,
        starts: formatDateTime(row.startsAt),
      }))}
      calendarHref="/calendar"
    />
  );
}
