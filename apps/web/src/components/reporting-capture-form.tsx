import {
  Notice,
  Panel,
  QueryState,
  RecordFacts,
  Select,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import {
  captureBody,
  metricLabel,
  reportingMonths,
} from '../lib/reporting-governance.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';
import { choiceField } from './record-choice.js';
import { loadedRecordField } from './record-selectors.js';

function errorOf(value: unknown) {
  return value instanceof Error ? value.message : undefined;
}

/**
 * Capture a metric observation for one UTC month from the published metric
 * catalog, either across every reporting grant this organization holds for
 * the metric or for one of its own scopes.
 */
export function ReportingCaptureForm({
  organizationId,
  onCaptured,
}: {
  organizationId: string;
  onCaptured: (observationId: string) => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [metricId, setMetricId] = useState('');
  const path = { organizationId };
  const metrics = useSdkQuery(
    `${scopeKey}:reporting-metrics:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/reporting/metrics',
          { headers, signal, params: { path } },
        ),
      ),
  );
  const grants = useSdkQuery(
    `${scopeKey}:reporting-metric-grants:${organizationId}:${metricId}`,
    (signal) =>
      metricId
        ? iterateCollection(
            async (cursor) =>
              unwrap(
                await client.GET(
                  '/api/v1/organizations/{organizationId}/reporting/metrics/{id}/grants',
                  {
                    headers,
                    signal,
                    params: {
                      path: { ...path, id: metricId },
                      query: {
                        limit: 99,
                        ...(cursor ? { after: cursor } : {}),
                      },
                    },
                  },
                ),
              ),
            { signal },
          )
        : Promise.resolve({ items: [], complete: true, nextCursor: null }),
  );
  const records = useSdkQuery(
    `${scopeKey}:reporting-scopes:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/organizations/{organizationId}/records', {
          headers: { 'x-becomuna-organization': organizationId },
          signal,
          params: { path, query: { limit: 99 } },
        }),
      ),
  );
  const scopes = (records.data?.items ?? []).map((item) => ({
    value: item.entityRefId,
    label: item.name,
    description: item.kind,
  }));
  const metric = metrics.data?.items.find(
    (item) => item.metricVersionId === metricId,
  );
  const grantIds = (grants.data?.items ?? []).map((item) => item.grantId);
  return (
    <Panel
      title="Capture an observation"
      description="Captures are immutable. A correction names the observation it replaces."
    >
      <QueryState
        loading={metrics.loading ? 'Loading the metric catalog.' : undefined}
        error={errorOf(metrics.error) ?? errorOf(grants.error)}
        onRetry={() => void metrics.refetch()}
      >
        {metric ? (
          <RecordFacts
            columns={2}
            items={[
              { label: 'Population', value: metric.population },
              { label: 'Unit', value: metric.unit },
              { label: 'Aggregation', value: metric.aggregation },
              { label: 'Time basis', value: metric.timeBasis },
              {
                label: 'Eligible reporting grants',
                value: grants.data ? String(grantIds.length) : 'Loading',
              },
              { label: 'Revision', value: String(metric.revision) },
            ]}
          />
        ) : null}
        {grants.data && !grants.data.complete ? (
          <Notice tone="info">
            Some reporting grants could not be loaded. Refresh before capturing
            across grants.
          </Notice>
        ) : null}
        <OperationForm
          compact
          fields={[
            {
              name: 'metricVersionId',
              label: 'Metric',
              type: 'select',
              required: true,
              options: (metrics.data?.items ?? []).map((item) => ({
                value: item.metricVersionId,
                label: metricLabel(item.metricCode),
              })),
              renderControl: ({ id, value, onChange, disabled }) => (
                <Select
                  id={id}
                  value={formText(value)}
                  disabled={disabled}
                  onChange={(event) => {
                    onChange(event.target.value);
                    setMetricId(event.target.value);
                  }}
                >
                  <option value="">Choose a metric</option>
                  {(metrics.data?.items ?? []).map((item) => (
                    <option
                      key={item.metricVersionId}
                      value={item.metricVersionId}
                    >
                      {metricLabel(item.metricCode)}
                    </option>
                  ))}
                </Select>
              ),
            },
            {
              name: 'month',
              label: 'Month (UTC)',
              type: 'select',
              required: true,
              options: reportingMonths(24),
            },
            {
              name: 'source',
              label: 'Source',
              type: 'select',
              required: true,
              initialValue: 'grants',
              options: [
                { value: 'grants', label: 'All eligible reporting grants' },
                { value: 'direct', label: 'One scope this organization owns' },
              ],
            },
            loadedRecordField(
              {
                name: 'scopeId',
                label: 'Scope',
                description: 'Only for one scope this organization owns.',
              },
              scopes,
              records.loading
                ? 'Loading your organization’s records.'
                : 'No matching record.',
            ),
            {
              name: 'currency',
              label: 'Currency (ISO code, money metrics only)',
            },
            choiceField(
              { name: 'predecessorId', label: 'Corrects (optional)' },
              organizationId,
              'metric_observation',
              { relatedField: 'metricVersionId', waitsFor: 'the metric' },
            ),
          ]}
          submitLabel="Capture observation"
          successLabel="Observation captured. Prepare a review before internal use."
          onSubmit={async (values) =>
            unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/reporting/observations',
                {
                  headers,
                  params: { path },
                  body: captureBody(values, grantIds),
                },
              ),
            )
          }
          onSuccess={(result) => onCaptured(result.observationId)}
        />
      </QueryState>
    </Panel>
  );
}
