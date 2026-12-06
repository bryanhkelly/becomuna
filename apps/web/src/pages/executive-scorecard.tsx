import { formatDateTime } from '../lib/format.js';
import {
  Button,
  DirectoryTable,
  EmptyState,
  QueryState,
  StatCard,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

const labels: Record<string, string> = {
  unique_enrolled_learners: 'Unique enrolled learners',
  verified_minutes: 'Verified learning minutes',
  completion_decisions: 'Completion decisions',
  sessions_ended: 'Delivered sessions',
  sites_created_still_active: 'New sites still active',
  funding_reconciled_receipts: 'Reconciled funding receipts',
};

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
  const { context } = useApiContext();
  const { session, scopeKey, headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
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
    <WorkspacePanel
      title="Executive scorecard"
      description="Approved organizational observations for the selected UTC calendar month."
    >
      <div className="action-row" role="group" aria-label="Scorecard period">
        <Button
          variant="outline"
          onClick={() => setOffset((value) => value - 1)}
        >
          Previous month
        </Button>
        <strong>{range.start.slice(0, 7)}</strong>
        <Button
          variant="outline"
          disabled={offset >= -1}
          onClick={() => setOffset((value) => value + 1)}
        >
          Next month
        </Button>
        {['USD', 'CAD', 'GBP', 'EUR'].map((code) => (
          <Button
            key={code}
            variant={currency === code ? 'secondary' : 'outline'}
            aria-pressed={currency === code}
            onClick={() => setCurrency(code)}
          >
            {code}
          </Button>
        ))}
        <Button variant="ghost" onClick={() => void query.refetch()}>
          Refresh
        </Button>
      </div>
      <WorkspaceNotice tone="info">
        Own-organization results only. Missing or unapproved observations are
        unavailable, not zero. Funding uses the selected currency without
        conversion.
      </WorkspaceNotice>
      <QueryState
        loading={query.loading ? 'Loading executive scorecard.' : undefined}
        error={query.error instanceof Error ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
      >
        {data ? (
          <>
            <div className="dashboard-grid">
              {data.items.map((row) => (
                <StatCard
                  key={row.metricCode}
                  label={labels[row.metricCode] ?? row.metricCode}
                  value={
                    row.state === 'approved_internal_only' && row.value !== null
                      ? row.unit === 'currency'
                        ? currency + ' ' + row.value
                        : row.value
                      : 'Unavailable'
                  }
                  hint={row.state.replaceAll('_', ' ')}
                  measureContext={{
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
                      session?.workspace.organizationName ??
                      'Selected organization',
                    period: range.start + ' to ' + range.end + ' (exclusive)',
                    timeBasis:
                      'UTC calendar month; metric-specific business date',
                    asOf: row.capturedAt ?? 'Unavailable',
                    source: 'Executive scorecard API',
                    verification: row.state,
                    missingValues: 'Unavailable is not zero.',
                  }}
                />
              ))}
            </div>
            <DirectoryTable
              label="Scorecard evidence"
              caption="Persisted metric observations and governance states."
              rows={data.items}
              rowKey={(row) => row.metricCode}
              columns={[
                {
                  id: 'metric',
                  title: 'Measure',
                  render: (row) => labels[row.metricCode] ?? row.metricCode,
                },
                {
                  id: 'population',
                  title: 'Population',
                  render: (row) => row.population,
                },
                {
                  id: 'state',
                  title: 'Governance',
                  render: (row) => row.state.replaceAll('_', ' '),
                },
                {
                  id: 'capture',
                  title: 'Captured',
                  render: (row) =>
                    row.capturedAt
                      ? formatDateTime(row.capturedAt)
                      : 'Not captured',
                },
              ]}
              empty={<EmptyState title="No scorecard measures returned" />}
            />
          </>
        ) : null}
      </QueryState>
    </WorkspacePanel>
  );
}
