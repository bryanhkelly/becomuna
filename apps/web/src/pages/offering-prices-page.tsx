import {
  Button,
  DirectoryTable,
  EmptyState,
  Notice,
  PageFrame,
  PageHeader,
  Panel,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { MutationNotice } from '../components/mutation-notice.js';
import { OperationForm, formText } from '../components/operation-form.js';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import {
  checkoutCurrencies,
  formatPrice,
  offeringPriceState,
  priceAmountInput,
  priceInstant,
  type OfferingPrice,
} from '../lib/learner-purchase.js';
import { useSdkQuery } from '../lib/query.js';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

const pricesPath =
  '/api/v1/organizations/{organizationId}/offering-versions/{offeringVersionId}/prices' as const;

/** Publisher price setup. Becomuna collects payment as merchant of record. */
export function OfferingPricesPage() {
  const { organizationId = '', offeringVersionId = '' } = useParams();
  const { client, scopeKey } = useScopedSdk();
  const confirmation = useBrentwoodConfirmation();
  const retirement = useSdkMutation<OfferingPrice>();
  const [retiringId, setRetiringId] = useState<string>();
  const headers = { 'x-becomuna-organization': organizationId };
  const path = { organizationId, offeringVersionId };
  const prices = useSdkQuery(
    `${scopeKey}:offering-prices:${organizationId}:${offeringVersionId}`,
    async (signal) =>
      unwrap(
        await client.GET(pricesPath, {
          headers,
          signal,
          params: { path, query: { limit: 100 } },
        }),
      ),
  );

  async function retire(price: OfferingPrice) {
    if (retiringId) return;
    const ok = await confirmation.ask(
      `Retire ${formatPrice(price.amount, price.currency)} now? Learners can no longer start a purchase at this price. Existing orders keep their terms.`,
    );
    if (!ok) return;
    setRetiringId(price.priceId);
    try {
      await retirement.execute(
        async () =>
          unwrap(
            await client.POST(`${pricesPath}/{priceId}/retirement`, {
              headers,
              params: { path: { ...path, priceId: price.priceId } },
              body: { validTo: new Date().toISOString() },
            }),
          ),
        { intent: `retire:${price.priceId}`, refresh: [prices.refetch] },
      );
    } finally {
      setRetiringId(undefined);
    }
  }

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Catalog / Prices"
        title="Offering prices"
        subtitle={<code>{offeringVersionId}</code>}
        actions={
          <Button asChild variant="outline">
            <Link to="/catalog">Catalog</Link>
          </Button>
        }
      />
      <Notice tone="info">
        Becomuna is the merchant of record. Learners pay Becomuna through hosted
        checkout and receive a Becomuna invoice. A price of 0 makes the offering
        free. Published prices are immutable; retire a price and publish a new
        one to change it.
      </Notice>
      <Panel
        title="Price schedule"
        description="Prices for this offering version, as the server records them."
      >
        <DirectoryTable
          label="Offering prices"
          caption="Published prices and their validity windows."
          rows={prices.data?.items ?? []}
          loading={prices.loading ? 'Loading prices.' : false}
          {...(prices.error instanceof Error
            ? { error: prices.error.message }
            : {})}
          onRetry={() => void prices.refetch()}
          rowKey={(row) => row.priceId}
          columns={[
            {
              id: 'amount',
              title: 'Price',
              render: (row) => (
                <strong>{formatPrice(row.amount, row.currency)}</strong>
              ),
            },
            {
              id: 'state',
              title: 'State',
              render: (row) => (
                <StatusBadge>{offeringPriceState(row)}</StatusBadge>
              ),
            },
            {
              id: 'from',
              title: 'Valid from',
              render: (row) => formatDateTime(row.validFrom),
            },
            {
              id: 'to',
              title: 'Valid to',
              render: (row) =>
                formatDateTime(row.validTo, { empty: 'Open ended' }),
            },
            {
              id: 'action',
              title: 'Action',
              render: (row) => (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={
                    offeringPriceState(row) === 'retired' || Boolean(retiringId)
                  }
                  loading={retiringId === row.priceId}
                  onClick={() => void retire(row)}
                >
                  Retire
                </Button>
              ),
            },
          ]}
          empty={
            <EmptyState
              title="No prices published"
              description="Learners cannot purchase this offering until a current price exists."
            />
          }
        />
        <MutationNotice
          error={retirement.error}
          refreshError={retirement.refreshError}
          accepted={retirement.accepted ? 'Price retired.' : undefined}
        />
      </Panel>
      <Panel
        title="Publish price"
        description="Requires finance authority for the publishing organization."
      >
        <OperationForm
          draftKey={`${organizationId}:${offeringVersionId}`}
          fields={[
            {
              name: 'amount',
              label: 'Amount',
              description: 'Up to two decimal places. Enter 0 for free.',
              required: true,
            },
            {
              name: 'currency',
              label: 'Currency',
              type: 'select',
              required: true,
              initialValue: 'USD',
              options: checkoutCurrencies.map((code) => ({
                value: code,
                label: code,
              })),
            },
            {
              name: 'validFrom',
              label: 'Available from (local time, optional)',
              description: 'Leave blank to make the price available now.',
              type: 'datetime-local',
            },
          ]}
          submitLabel="Publish price"
          successLabel="Price published."
          onSubmit={async (values) =>
            unwrap(
              await client.POST(pricesPath, {
                headers,
                params: { path },
                body: {
                  amount: priceAmountInput(formText(values.amount)),
                  currency: formText(values.currency),
                  validFrom: priceInstant(
                    formText(values.validFrom),
                    'start time',
                  ),
                  idempotencyKey: formText(values.idempotencyKey),
                },
              }),
            )
          }
          refresh={[prices.refetch]}
          renderResult={(result) => (
            <p>
              Published {formatPrice(result.amount, result.currency)} from{' '}
              {formatDateTime(result.validFrom)}.
            </p>
          )}
        />
      </Panel>
    </PageFrame>
  );
}
