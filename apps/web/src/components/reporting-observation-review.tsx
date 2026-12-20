import {
  Panel,
  QueryState,
  RecordFacts,
  StatusBadge,
} from '@becomuna/brentwood';
import { unwrap, unwrapOptional } from '../lib/api.js';
import { formatDate, formatDateTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import {
  reviewDecidable,
  reviewRevocable,
  reviewStateLabel,
  type ReportingAuthority,
} from '../lib/reporting-governance.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm } from './operation-form.js';
import { ReportingCoverageProposal } from './reporting-coverage-forms.js';

function errorOf(value: unknown) {
  return value instanceof Error ? value.message : undefined;
}

/** One observation's governance: status, review lifecycle and coverage. */
export function ReportingObservationReview({
  organizationId,
  observationId,
  label,
  authority,
  onChanged,
}: {
  organizationId: string;
  observationId: string;
  label: string;
  authority: ReportingAuthority;
  onChanged: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const path = { organizationId };
  const query = useSdkQuery(
    `${scopeKey}:reporting-observation:${organizationId}:${observationId}`,
    async (signal) => {
      const observation = unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/reporting/observations/{id}',
          { headers, signal, params: { path: { ...path, id: observationId } } },
        ),
      );
      const review =
        observation.reviewId && authority.readStatus
          ? unwrapOptional(
              await client.GET(
                '/api/v1/organizations/{organizationId}/reporting/reviews/{id}',
                {
                  headers,
                  signal,
                  params: { path: { ...path, id: observation.reviewId } },
                },
              ),
            )
          : null;
      return { observation, review };
    },
  );
  const refresh = () => {
    void query.refetch();
    onChanged();
  };
  const observation = query.data?.observation;
  const reviewId = observation?.reviewId ?? null;
  const state = query.data?.review?.state ?? observation?.reviewState ?? '';
  return (
    <QueryState
      loading={query.loading ? 'Loading observation status.' : undefined}
      error={errorOf(query.error)}
      onRetry={() => void query.refetch()}
    >
      {observation ? (
        <Panel
          title={label}
          description="Status only: values, counts and source records are never shown here."
        >
          <StatusBadge>{reviewStateLabel(state)}</StatusBadge>
          <RecordFacts
            columns={2}
            items={[
              {
                label: 'Period',
                value: `${formatDate(observation.periodStart)} to ${formatDate(observation.periodEndExclusive)} (exclusive)`,
              },
              {
                label: 'Captured',
                value: formatDateTime(observation.capturedAt),
              },
              {
                label: 'Review',
                value: reviewId ? 'Prepared' : 'Not prepared',
              },
              { label: 'Disclosure', value: 'Withheld' },
            ]}
          />
          {!reviewId && authority.prepare ? (
            <OperationForm
              compact
              fields={[]}
              submitLabel="Prepare review"
              successLabel="Review prepared. Another authorized person must decide it."
              onSubmit={async () =>
                unwrap(
                  await client.POST(
                    '/api/v1/organizations/{organizationId}/reporting/reviews',
                    { headers, params: { path }, body: { observationId } },
                  ),
                )
              }
              onSuccess={refresh}
            />
          ) : null}
          {reviewId && authority.review && reviewDecidable(state) ? (
            <OperationForm
              compact
              fields={[
                {
                  name: 'decision',
                  label: 'Decision',
                  type: 'select',
                  required: true,
                  description:
                    'You cannot decide a review you prepared. Approval is for internal use only.',
                  options: [
                    { value: 'approved', label: 'Approve for internal use' },
                    { value: 'rejected', label: 'Reject' },
                  ],
                },
              ]}
              submitLabel="Record decision"
              onSubmit={async (values) =>
                unwrap(
                  await client.POST(
                    '/api/v1/organizations/{organizationId}/reporting/reviews/{id}/decision',
                    {
                      headers,
                      params: { path: { ...path, id: reviewId } },
                      body: {
                        decision:
                          values['decision'] === 'approved'
                            ? 'approved'
                            : 'rejected',
                      },
                    },
                  ),
                )
              }
              onSuccess={refresh}
            />
          ) : null}
          {reviewId && authority.revoke && reviewRevocable(state) ? (
            <OperationForm
              compact
              fields={[]}
              submitLabel="Revoke review"
              submitTone="danger"
              successLabel="Review revoked. The observation needs a new review before internal use."
              onSubmit={async () =>
                unwrap(
                  await client.POST(
                    '/api/v1/organizations/{organizationId}/reporting/reviews/{id}/revoke',
                    { headers, params: { path: { ...path, id: reviewId } } },
                  ),
                )
              }
              onSuccess={refresh}
            />
          ) : null}
          {authority.coveragePrepare ? (
            <ReportingCoverageProposal
              organizationId={organizationId}
              observationId={observationId}
              scopeId={observation.scopeId}
              onProposed={refresh}
            />
          ) : null}
        </Panel>
      ) : null}
    </QueryState>
  );
}
