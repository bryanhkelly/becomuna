import {
  MyPurchaseReceiptPage as MyPurchaseReceiptView,
  MyPurchasesPage as MyPurchasesView,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import {
  formatPrice,
  isZeroAmount,
  purchaseReceiptDetails,
} from '../lib/learner-purchase.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { recordPath } from '../lib/record-routes.js';

/** The signed-in person's own invoices and receipts. */
export function MyPurchasesPage() {
  const { client, scopeKey } = useScopedSdk();
  const [cursor, setCursor] = useState<string>();
  const invoices = useSdkQuery(
    `${scopeKey}:my-purchases:${cursor || 'first'}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/invoices', {
          signal,
          params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
        }),
      ),
  );
  const entitlements = useSdkQuery(
    `${scopeKey}:my-entitlements`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/entitlements', {
          signal,
          params: { query: { limit: 100 } },
        }),
      ),
  );
  return (
    <MyPurchasesView
      frameId="main-content"
      access={queryView(entitlements, 'Loading your access.')}
      accessItems={(entitlements.data?.items ?? []).map((entitlement) => ({
        id: entitlement.id,
        title: entitlement.title,
        state: entitlement.state,
        active: entitlement.state === 'active',
        ...(entitlement.validTo
          ? { validUntil: formatDate(entitlement.validTo) }
          : {}),
      }))}
      onRetryAccess={() => void entitlements.refetch()}
      receipts={queryView(invoices, 'Loading your purchases.')}
      receiptItems={(invoices.data?.items ?? []).map((invoice) => ({
        id: invoice.id,
        href: recordPath({ kind: 'purchase', invoiceId: invoice.id }),
        total: formatPrice(invoice.total, invoice.currency),
        ...(isZeroAmount(invoice.outstanding)
          ? {}
          : { due: formatPrice(invoice.outstanding, invoice.currency) }),
        ...(invoice.issuedAt ? { issuedAt: formatDate(invoice.issuedAt) } : {}),
      }))}
      onRetryReceipts={() => void invoices.refetch()}
      canGoToFirstPage={Boolean(cursor) && !invoices.loading}
      canGoToNextPage={Boolean(invoices.data?.nextCursor) && !invoices.loading}
      onFirstPage={() => setCursor(undefined)}
      onNextPage={() => setCursor(invoices.data?.nextCursor || undefined)}
    />
  );
}

export function MyPurchaseReceiptPage() {
  const { invoiceId = '' } = useParams();
  const { client, scopeKey } = useScopedSdk();
  const invoice = useSdkQuery(
    `${scopeKey}:purchase-invoice:${invoiceId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/invoices/{invoiceId}', {
          signal,
          params: { path: { invoiceId } },
        }),
      ),
  );
  return (
    <MyPurchaseReceiptView
      frameId="main-content"
      purchasesHref="/me/purchases"
      receipt={queryView(invoice, 'Loading the receipt.')}
      {...(invoice.data
        ? { details: purchaseReceiptDetails(invoice.data) }
        : {})}
      onRetry={() => void invoice.refetch()}
    />
  );
}
