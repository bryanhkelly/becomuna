import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDateTime } from '../lib/format.js';
import { ExecutiveScorecardPage as ExecutiveScorecardView } from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { metricLabel } from '../lib/reporting-governance.js';
import { ReportingGovernance } from '../components/reporting-governance.js';

const currencies = ['USD', 'CAD', 'GBP', 'EUR'];

export function executiveMonth(offset: number, now = new Date()) {
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1),
  );
  const end = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1),
  );
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
}

export function ExecutiveScorecard() {
  const { client, session, scopeKey, headers } = useScopedSdk();
  const [offset, setOffset] = useState(-1);
  const [currency, setCurrency] = useState('USD');
  const range = executiveMonth(offset);
  const organizationId = session?.workspace.organizationId;
  const query = useSdkQuery(
    `${scopeKey}:executive-scorecard:${range.start}:${range.end}:${currency}`,
    async (signal) => {
      if (!organizationId) throw new Error('Select an organization workspace.');
      return unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/reporting/executive-scorecard',
          {
            headers,
            signal,
            params: { path: { organizationId }, query: { ...range, currency } },
          },
        ),
      );
    },
  );
  const data = query.loading || query.error ? undefined : query.data;
  return (
    <>
      <ExecutiveScorecardView
        periodLabel={range.start.slice(0, 7)}
        onPreviousMonth={() => setOffset((value) => value - 1)}
        onNextMonth={() => setOffset((value) => value + 1)}
        nextDisabled={offset >= -1}
        currencies={currencies}
        currency={currency}
        onCurrencyChange={setCurrency}
        scorecard={queryView(
          { ...query, data },
          'Loading executive scorecard.',
        )}
        onRefresh={() => void query.refetch()}
        measures={(data?.items ?? []).map((row) => ({
          id: row.metricCode,
          label: metricLabel(row.metricCode),
          value:
            row.state === 'approved_internal_only' && row.value !== null
              ? row.unit === 'currency'
                ? currency + ' ' + row.value
                : row.value
              : 'Unavailable',
          population: row.population,
          governance: row.state.replaceAll('_', ' '),
          captured: row.capturedAt
            ? formatDateTime(row.capturedAt)
            : 'Not captured',
          measure: {
            id: row.metricVersionId,
            definition: row.population,
            population: row.population,
            unit:
              row.unit === 'minutes'
                ? 'minutes'
                : row.unit === 'currency'
                  ? 'decimal'
                  : 'count',
            aggregation: 'Canonical persisted metric observation',
            scope:
              session?.workspace.organizationName ?? 'Selected organization',
            period: range.start + ' to ' + range.end + ' (exclusive)',
            timeBasis: 'UTC calendar month; metric-specific business date',
            asOf: row.capturedAt ?? 'Unavailable',
            source: 'Executive scorecard API',
            verification: row.state,
            missingValues: 'Unavailable is not zero.',
          },
        }))}
      />
      {organizationId ? (
        <ReportingGovernance
          organizationId={organizationId}
          observations={(data?.items ?? []).flatMap((row) =>
            row.observationId
              ? [{ id: row.observationId, label: metricLabel(row.metricCode) }]
              : [],
          )}
          onChanged={() => void query.refetch()}
        />
      ) : null}
    </>
  );
}
