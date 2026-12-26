import { PurchaseReturnPage as PurchaseReturnView } from '@becomuna/brentwood/pages';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import {
  checkoutDestination,
  paymentStatus,
  purchaseReceiptDetails,
  readPurchaseReturn,
} from '../lib/learner-purchase.js';
import { queryView } from '../lib/page-state.js';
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
      <PurchaseReturnView
        frameId="main-content"
        invalidLink
        purchasesHref="/me/settings/purchases"
      />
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
        href: `/organizations/${encodeURIComponent(buyer)}/purchasing`,
        label: 'Curriculum purchases',
      }
    : { href: '/me/settings/purchases', label: 'My purchases' };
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

  return (
    <PurchaseReturnView
      frameId="main-content"
      outcome={outcome}
      {...(status ? { status } : {})}
      purchasesLink={purchasesLink}
      organizationPurchase={Boolean(buyer)}
      discoverHref="/discover"
      waiting={waiting}
      invoice={queryView(invoice, 'Loading your receipt.')}
      {...(invoice.data
        ? { receipt: purchaseReceiptDetails(invoice.data) }
        : {})}
      onRetry={() => void invoice.refetch()}
      onCheckAgain={() => {
        setAttempts(0);
        void invoice.refetch();
      }}
      payment={
        retry.pending
          ? { kind: 'pending' }
          : retry.error
            ? {
                kind: 'failed',
                detail:
                  retry.error instanceof Error
                    ? retry.error.message
                    : 'The payment page could not be opened.',
              }
            : { kind: 'idle' }
      }
      onReturnToPayment={resume}
    />
  );
}
