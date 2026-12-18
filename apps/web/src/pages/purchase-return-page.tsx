import {
  Button,
  Notice,
  PageFrame,
  PageHeader,
  QueryState,
} from '@becomuna/brentwood';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { PurchaseReceipt } from '../components/purchase-receipt.js';
import { unwrap } from '../lib/api.js';
import {
  checkoutDestination,
  paymentStatus,
  readPurchaseReturn,
} from '../lib/learner-purchase.js';
import { useSdkQuery } from '../lib/query.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

const POLL_INTERVAL_MS = 3000;
const POLL_ATTEMPTS = 20;

/** Landing page after hosted checkout. The provider redirect is not proof of
 * payment: the page waits for the verified payment to reach the ledger. */
export function PurchaseReturnPage() {
  const { outcome } = useParams();
  const { search } = useLocation();
  const target = readPurchaseReturn(outcome, search);
  if (!target) {
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <PageHeader eyebrow="Purchase" title="Purchase not found" />
        <Notice tone="attention">
          This payment link is incomplete. Your purchases are listed in{' '}
          <Link to="/me/purchases">My purchases</Link>.
        </Notice>
      </PageFrame>
    );
  }
  return <PurchaseReturn key={target.invoiceId} {...target} />;
}

function PurchaseReturn({
  outcome,
  orderId,
  invoiceId,
}: {
  outcome: 'complete' | 'cancelled';
  orderId: string;
  invoiceId: string;
}) {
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
  const status = invoice.data ? paymentStatus(invoice.data) : undefined;
  // A curriculum license is bought by an organization, not a person.
  const buyer = invoice.data?.payerOrganizationId ?? null;
  const purchasesLink = buyer
    ? {
        to: `/organizations/${encodeURIComponent(buyer)}/purchasing`,
        label: 'Curriculum purchases',
      }
    : { to: '/me/purchases', label: 'My purchases' };
  const [attempts, setAttempts] = useState(0);
  const refetch = useRef(invoice.refetch);
  refetch.current = invoice.refetch;
  const waiting =
    outcome === 'complete' && status === 'awaiting' && attempts < POLL_ATTEMPTS;
  useEffect(() => {
    if (!waiting || invoice.loading) return;
    const timer = window.setTimeout(() => {
      setAttempts((value) => value + 1);
      void refetch.current();
    }, POLL_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [waiting, invoice.loading, attempts]);

  const retry = useSdkMutation<string>();
  const resume = () =>
    void retry.execute(
      async () => {
        const checkout = buyer
          ? unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/curriculum-purchases/{orderId}/checkout',
                {
                  headers: { 'x-becomuna-organization': buyer },
                  params: { path: { organizationId: buyer, orderId } },
                },
              ),
            )
          : unwrap(
              await client.POST('/api/v1/purchases/{orderId}/checkout', {
                params: { path: { orderId } },
              }),
            );
        const url = checkoutDestination(checkout.checkoutUrl);
        if (!url) throw new Error('The payment page could not be opened.');
        return url;
      },
      {
        intent: orderId,
        onAccepted: (url) => window.location.assign(url),
      },
    );

  const title =
    status === 'paid'
      ? 'Payment received'
      : outcome === 'cancelled'
        ? 'Payment not completed'
        : 'Confirming your payment';
  return (
    <PageFrame id="main-content" tabIndex={-1}>
      <PageHeader
        eyebrow="Purchase"
        title={title}
        actions={
          <Button asChild variant="secondary">
            <Link to={purchasesLink.to}>{purchasesLink.label}</Link>
          </Button>
        }
      />
      <QueryState
        loading={
          invoice.loading && !invoice.data ? 'Loading your receipt.' : undefined
        }
        error={
          invoice.error instanceof Error ? invoice.error.message : undefined
        }
        onRetry={() => void invoice.refetch()}
      >
        {status === 'paid' && buyer ? (
          <Notice tone="success" announcement="polite">
            Your payment is recorded. The seller fulfills the curriculum license
            next; follow it in{' '}
            <Link to={purchasesLink.to}>{purchasesLink.label}</Link>.
          </Notice>
        ) : status === 'paid' ? (
          <Notice tone="success" announcement="polite">
            Your payment is recorded. Access is granted once fulfillment
            completes; then register for a Class from{' '}
            <Link to="/discover">Discover</Link>.
          </Notice>
        ) : outcome === 'cancelled' ? (
          <Notice tone="attention">
            No payment was taken. Your order is saved and you can return to the
            payment page.
          </Notice>
        ) : waiting ? (
          <Notice tone="info" announcement="polite">
            Waiting for the payment provider to confirm. This usually takes a
            few seconds.
          </Notice>
        ) : status === 'awaiting' ? (
          <Notice tone="attention">
            We have not received confirmation yet. If you were charged, the
            payment will appear here automatically; you do not need to pay
            again.
          </Notice>
        ) : null}
        {status === 'awaiting' && !waiting ? (
          <div className="action-row">
            {outcome === 'cancelled' ? (
              <Button type="button" disabled={retry.pending} onClick={resume}>
                {retry.pending ? 'Opening payment…' : 'Return to payment'}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setAttempts(0);
                  void invoice.refetch();
                }}
              >
                Check again
              </Button>
            )}
          </div>
        ) : null}
        {retry.error ? (
          <Notice tone="danger" announcement="assertive">
            {retry.error instanceof Error
              ? retry.error.message
              : 'The payment page could not be opened.'}
          </Notice>
        ) : null}
        {invoice.data ? <PurchaseReceipt invoice={invoice.data} /> : null}
      </QueryState>
    </PageFrame>
  );
}
