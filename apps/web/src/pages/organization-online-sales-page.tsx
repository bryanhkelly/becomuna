import { type PageCommandState } from '@becomuna/brentwood';
import {
  OrganizationOnlineSalesPage as OrganizationOnlineSalesView,
  type OnlineSaleRefundDraft,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import {
  checkoutDestination,
  formatPrice,
  isZeroAmount,
  pendingReconciliation,
} from '../lib/learner-purchase.js';
import type { OperationField } from '../lib/operation-draft.js';
import { usePageDraft } from '../lib/page-draft.js';
import { commandState, queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

const emptyRefund: OnlineSaleRefundDraft = { orderId: '', amount: '' };

/** Seller finance view of hosted-checkout sales. Becomuna is merchant of
 * record: refunds go back through the payment provider, and access is revoked
 * only when finance reconciles a refund the provider has settled. */
export function OrganizationOnlineSalesPage() {
  const { organizationId = '' } = useParams();
  const { session, scopeKey } = useScopedSdk();
  if (
    !session?.workspace.capabilities.includes('read_finance') ||
    session.workspace.organizationId !== organizationId
  ) {
    return <OrganizationOnlineSalesView frameId="main-content" unavailable />;
  }
  return (
    <OnlineSales
      key={`${scopeKey}:${organizationId}`}
      organizationId={organizationId}
      canRefund={session.workspace.capabilities.includes('write_finance')}
    />
  );
}

/** A redirecting command: failures are shown, acceptance leaves the page. */
function redirectState(
  mutation: {
    pending: boolean;
    error: unknown;
  },
  failure: string,
): PageCommandState {
  if (mutation.pending) return { kind: 'pending' };
  if (mutation.error)
    return {
      kind: 'failed',
      detail:
        mutation.error instanceof Error ? mutation.error.message : failure,
    };
  return { kind: 'idle' };
}

function OnlineSales({
  organizationId,
  canRefund,
}: {
  organizationId: string;
  canRefund: boolean;
}) {
  const { client, scopeKey } = useScopedSdk();
  const reconciliation = useSdkMutation<unknown>();
  const [reconcilingId, setReconcilingId] = useState<string>();
  const headers = { 'x-becomuna-organization': organizationId };
  const path = { params: { path: { organizationId } } };
  const sales = useSdkQuery(
    `${scopeKey}:online-sales:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/purchase-payments',
          { headers, signal, params: { path: { organizationId } } },
        ),
      ),
  );
  const disputes = useSdkQuery(
    `${scopeKey}:online-disputes:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/purchase-disputes',
          { headers, signal, params: { path: { organizationId } } },
        ),
      ),
  );
  const account = useSdkQuery(
    `${scopeKey}:payout-account:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/payout-account',
          { headers, signal, ...path },
        ),
      ),
  );
  const transfers = useSdkQuery(
    `${scopeKey}:seller-transfers:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/seller-transfers',
          { headers, signal, ...path },
        ),
      ).items,
  );
  const supplierTransfers = useSdkQuery(
    `${scopeKey}:supplier-transfers:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/supplier-transfers',
          {
            headers: { 'x-becomuna-organization': organizationId },
            signal,
            params: { path: { organizationId } },
          },
        ),
      ).items,
  );
  const onboarding = useSdkMutation<string>();
  const refunding = useSdkMutation<{
    amount: string;
    currency: string;
    state: string;
  }>();
  const saleItems = sales.data?.items ?? [];
  const refundable = saleItems.filter((sale) => !isZeroAmount(sale.refundable));
  const refundFields: readonly OperationField[] = [
    {
      name: 'orderId',
      label: 'Purchase',
      type: 'select',
      required: true,
      options: refundable.map((sale) => ({
        value: sale.orderId,
        label: sale.orderId,
      })),
    },
    { name: 'amount', label: 'Amount (optional)' },
  ];
  const refundDraft = usePageDraft(emptyRefund, refundFields, {
    ...refunding,
    draftKey: organizationId,
  });

  async function reconcile(paymentId: string, refundId: string) {
    const sale = saleItems.find((item) => item.paymentId === paymentId);
    if (reconcilingId || !sale) return;
    setReconcilingId(refundId);
    try {
      await reconciliation.execute(
        async (idempotencyKey) =>
          unwrap(
            await client.POST(
              '/api/v1/purchases/{orderId}/refund-allocations',
              {
                headers,
                params: { path: { orderId: sale.orderId } },
                body: { refundId, idempotencyKey },
              },
            ),
          ),
        { intent: `reconcile:${refundId}`, refresh: [sales.refetch] },
      );
    } finally {
      setReconcilingId(undefined);
    }
  }

  const startOnboarding = () =>
    void onboarding.execute(
      async () => {
        const link = unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/payout-account/onboarding',
            { headers, ...path },
          ),
        );
        const url = checkoutDestination(link.onboardingUrl);
        if (!url) throw new Error('The payout setup page could not be opened.');
        return url;
      },
      {
        intent: `payout-onboarding:${organizationId}`,
        onAccepted: (url) => window.location.assign(url),
      },
    );

  const currentAccount = account.data?.account;
  const refundResult = refunding.result;
  return (
    <OrganizationOnlineSalesView
      frameId="main-content"
      billingHref={`/organizations/${organizationId}/billing`}
      canRefund={canRefund}
      onRefresh={() => {
        void sales.refetch();
        void disputes.refetch();
      }}
      sales={queryView(sales, 'Loading online sales.')}
      saleItems={saleItems.map((sale) => ({
        id: sale.paymentId,
        orderId: sale.orderId,
        paid: formatPrice(sale.paid, sale.currency),
        lineState: sale.lineState,
        settledAt: formatDateTime(sale.settledAt),
        refundable: formatPrice(sale.refundable, sale.currency),
        canRequestRefund: !isZeroAmount(sale.refundable),
        refunds: sale.refunds.map((refund) => ({
          id: refund.refundId,
          amount: formatPrice(refund.amount, sale.currency),
          state: refund.state,
          canReconcile: canRefund && pendingReconciliation(refund),
        })),
      }))}
      onRetrySales={() => void sales.refetch()}
      reconciliation={commandState(reconciliation, 'Refund reconciled.')}
      {...(reconcilingId ? { reconcilingId } : {})}
      onReconcile={(paymentId, refundId) => void reconcile(paymentId, refundId)}
      disputes={queryView(disputes, 'Loading disputes.')}
      disputeItems={(disputes.data?.items ?? []).map((dispute) => ({
        id: dispute.disputeId,
        amount: formatPrice(dispute.amount, dispute.currency),
        state: dispute.state,
        reason: dispute.reason,
        openedAt: formatDateTime(dispute.openedAt),
        ...(dispute.evidenceDueBy
          ? { evidenceDueBy: formatDateTime(dispute.evidenceDueBy) }
          : {}),
        ...(dispute.closedAt
          ? { closedAt: formatDateTime(dispute.closedAt) }
          : {}),
        orderId: dispute.orderId,
        paymentReference: dispute.paymentReference,
      }))}
      onRetryDisputes={() => void disputes.refetch()}
      payoutAccount={queryView(account, 'Loading payout account.')}
      payoutsAvailable={!account.data || account.data.available}
      {...(currentAccount
        ? {
            account: {
              state: currentAccount.state,
              feePercent: (currentAccount.feeBasisPoints / 100).toFixed(2),
              checkedAt: formatDateTime(currentAccount.updatedAt),
            },
          }
        : {})}
      onRetryPayoutAccount={() => void account.refetch()}
      payoutSetup={redirectState(
        onboarding,
        'Payout setup could not be opened.',
      )}
      onSetUpPayouts={startOnboarding}
      payouts={queryView(transfers, 'Loading payouts.')}
      payoutItems={(transfers.data ?? []).map((transfer) => ({
        id: transfer.transferId,
        net: formatPrice(transfer.net, transfer.currency),
        gross: formatPrice(transfer.gross, transfer.currency),
        fee: formatPrice(transfer.fee, transfer.currency),
        ...(Number(transfer.supplierShare) > 0
          ? {
              supplierShare: formatPrice(
                transfer.supplierShare,
                transfer.currency,
              ),
            }
          : {}),
        ...(Number(transfer.reversed) > 0
          ? { reversed: formatPrice(transfer.reversed, transfer.currency) }
          : {}),
        createdAt: formatDateTime(transfer.createdAt),
        orderId: transfer.orderId,
      }))}
      onRetryPayouts={() => void transfers.refetch()}
      supplierPayouts={queryView(
        supplierTransfers,
        'Loading supplier payouts.',
      )}
      supplierPayoutItems={(supplierTransfers.data ?? []).map((transfer) => ({
        id: transfer.transferId,
        amount: formatPrice(transfer.amount, transfer.currency),
        title: transfer.title,
        ...(Number(transfer.reversed) > 0
          ? { reversed: formatPrice(transfer.reversed, transfer.currency) }
          : {}),
        createdAt: formatDateTime(transfer.createdAt),
        orderId: transfer.orderId,
      }))}
      onRetrySupplierPayouts={() => void supplierTransfers.refetch()}
      refundDraft={refundDraft.values}
      onRefundDraftChange={(next) => {
        if (refunding.pending) return;
        refundDraft.update(next);
        refunding.reset();
      }}
      refundDirty={refundDraft.dirty}
      refundErrors={refundDraft.errors}
      refund={commandState(
        refunding,
        refundResult
          ? `Refund requested. It completes when the payment provider confirms it. Refund of ${formatPrice(refundResult.amount, refundResult.currency)} is ${refundResult.state}.`
          : 'Refund requested. It completes when the payment provider confirms it.',
      )}
      onRequestRefund={() => {
        if (refunding.pending || !refundDraft.validate()) return;
        const values = refundDraft.values;
        void refunding.execute(
          async (idempotencyKey) => {
            const amount = values.amount.trim();
            if (amount && !/^[0-9]{1,12}(\.[0-9]{1,2})?$/.test(amount))
              throw new Error('Enter an amount such as 25 or 25.50.');
            return unwrap(
              await client.POST('/api/v1/purchases/{orderId}/refunds', {
                headers,
                params: { path: { orderId: values.orderId } },
                body: {
                  ...(amount ? { amount } : {}),
                  idempotencyKey,
                },
              }),
            );
          },
          { refresh: [sales.refetch] },
        );
      }}
    />
  );
}
