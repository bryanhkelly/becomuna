import {
  OfferingPricesPage as OfferingPricesView,
  type OfferingPriceDraft,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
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
import type { OperationField } from '../lib/operation-draft.js';
import { usePageDraft } from '../lib/page-draft.js';
import { commandState, queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

const pricesPath =
  '/api/v1/organizations/{organizationId}/offering-versions/{offeringVersionId}/prices' as const;

const emptyDraft: OfferingPriceDraft = {
  amount: '',
  currency: 'USD',
  validFrom: '',
};

const fields: readonly OperationField[] = [
  { name: 'amount', label: 'Amount', required: true },
  {
    name: 'currency',
    label: 'Currency',
    type: 'select',
    required: true,
    options: checkoutCurrencies.map((code) => ({ value: code, label: code })),
  },
  {
    name: 'validFrom',
    label: 'Available from (local time, optional)',
    type: 'datetime-local',
  },
];

/** Publisher price setup. Becomuna collects payment as merchant of record. */
export function OfferingPricesPage() {
  const { organizationId = '', offeringVersionId = '' } = useParams();
  const { client, scopeKey } = useScopedSdk();
  const retirement = useSdkMutation<OfferingPrice>();
  const publishing = useSdkMutation<OfferingPrice>();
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
          params: { path, query: { limit: 99 } },
        }),
      ),
  );
  const draft = usePageDraft(emptyDraft, fields, {
    ...publishing,
    draftKey: `${organizationId}:${offeringVersionId}`,
  });
  const items = prices.data?.items ?? [];

  async function retire(priceId: string) {
    const price = items.find((item) => item.priceId === priceId);
    if (retiringId || !price) return;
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

  const published = publishing.result;
  return (
    <OfferingPricesView
      frameId="main-content"
      offeringVersionId={offeringVersionId}
      catalogHref="/programs"
      prices={queryView(prices, 'Loading prices.')}
      items={items.map((row) => ({
        id: row.priceId,
        price: formatPrice(row.amount, row.currency),
        state: offeringPriceState(row),
        validFrom: formatDateTime(row.validFrom),
        ...(row.validTo ? { validTo: formatDateTime(row.validTo) } : {}),
      }))}
      onRetry={() => void prices.refetch()}
      retirement={commandState(retirement, 'Price retired.')}
      {...(retiringId ? { retiringId } : {})}
      onRetire={(priceId) => void retire(priceId)}
      currencies={checkoutCurrencies}
      draft={draft.values}
      onDraftChange={(next) => {
        if (publishing.pending) return;
        draft.update(next);
        publishing.reset();
      }}
      dirty={draft.dirty}
      errors={draft.errors}
      publish={commandState(
        publishing,
        published
          ? `Price published. Published ${formatPrice(published.amount, published.currency)} from ${formatDateTime(published.validFrom)}.`
          : 'Price published.',
      )}
      onPublish={() => {
        if (publishing.pending || !draft.validate()) return;
        const values = draft.values;
        void publishing.execute(
          async (idempotencyKey) =>
            unwrap(
              await client.POST(pricesPath, {
                headers,
                params: { path },
                body: {
                  amount: priceAmountInput(values.amount),
                  currency: values.currency,
                  validFrom: priceInstant(values.validFrom, 'start time'),
                  idempotencyKey,
                },
              }),
            ),
          { refresh: [prices.refetch] },
        );
      }}
    />
  );
}
