import {
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  Panel,
  QueryState,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PurchaseReceipt } from '../components/purchase-receipt.js';
import { unwrap } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import { formatPrice, isZeroAmount } from '../lib/learner-purchase.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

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
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Personal"
        title="My purchases"
        subtitle="Receipts and balances for purchases you made."
      />
      <Panel
        title="My access"
        description="Offerings you are entitled to use. Access is granted only after the server records payment or a free purchase."
      >
        <QueryState
          loading={entitlements.loading ? 'Loading your access.' : undefined}
          error={
            entitlements.error instanceof Error
              ? entitlements.error.message
              : undefined
          }
          onRetry={() => void entitlements.refetch()}
          isEmpty={
            !entitlements.loading && entitlements.data?.items.length === 0
          }
          empty={
            <EmptyState
              title="No access yet"
              description="Completed purchases grant access here."
              kind="records"
            />
          }
        >
          <ul className="workspace-list">
            {entitlements.data?.items.map((entitlement) => (
              <li key={entitlement.id}>
                <strong>{entitlement.title}</strong>
                <StatusBadge
                  tone={entitlement.state === 'active' ? 'success' : 'neutral'}
                >
                  {entitlement.state}
                </StatusBadge>
                <small>
                  {entitlement.validTo
                    ? `Until ${formatDate(entitlement.validTo)}`
                    : 'No end date'}
                </small>
              </li>
            ))}
          </ul>
        </QueryState>
      </Panel>
      <Panel title="Receipts">
        <QueryState
          loading={invoices.loading ? 'Loading your purchases.' : undefined}
          error={
            invoices.error instanceof Error ? invoices.error.message : undefined
          }
          onRetry={() => void invoices.refetch()}
          isEmpty={!invoices.loading && invoices.data?.items.length === 0}
          empty={
            <EmptyState
              title="No purchases yet"
              description="Purchases you make from Discover appear here."
              kind="records"
            />
          }
        >
          <ul className="workspace-list">
            {invoices.data?.items.map((invoice) => (
              <li key={invoice.id}>
                <Link to={`/me/purchases/${invoice.id}`}>
                  {formatPrice(invoice.total, invoice.currency)}
                </Link>
                <StatusBadge
                  tone={
                    isZeroAmount(invoice.outstanding) ? 'success' : 'attention'
                  }
                >
                  {isZeroAmount(invoice.outstanding)
                    ? 'Paid'
                    : `Due ${formatPrice(invoice.outstanding, invoice.currency)}`}
                </StatusBadge>
                <small>
                  {invoice.issuedAt
                    ? formatDate(invoice.issuedAt)
                    : 'Not issued'}
                </small>
              </li>
            ))}
          </ul>
          <div className="action-row">
            <Button
              type="button"
              variant="outline"
              disabled={!cursor || invoices.loading}
              onClick={() => setCursor(undefined)}
            >
              First page
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!invoices.data?.nextCursor || invoices.loading}
              onClick={() => setCursor(invoices.data?.nextCursor || undefined)}
            >
              Next page
            </Button>
          </div>
        </QueryState>
      </Panel>
    </PageFrame>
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
    <PageFrame id="main-content" tabIndex={-1}>
      <PageHeader
        eyebrow="Personal"
        title="Purchase receipt"
        actions={
          <Button asChild variant="secondary">
            <Link to="/me/purchases">My purchases</Link>
          </Button>
        }
      />
      <QueryState
        loading={invoice.loading ? 'Loading the receipt.' : undefined}
        error={
          invoice.error instanceof Error ? invoice.error.message : undefined
        }
        onRetry={() => void invoice.refetch()}
      >
        {invoice.data ? <PurchaseReceipt invoice={invoice.data} /> : null}
      </QueryState>
    </PageFrame>
  );
}
