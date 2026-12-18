import {
  Button,
  EmptyState,
  Notice,
  PageFrame,
  PageHeader,
  Panel,
  QueryState,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { paths } from '@becomuna/sdk';
import { MutationNotice } from '../components/mutation-notice.js';
import { OperationForm, formText } from '../components/operation-form.js';
import {
  SellerPayoutsPanel,
  SupplierPayoutsPanel,
} from '../components/seller-payouts-panel.js';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import {
  formatPrice,
  isZeroAmount,
  pendingReconciliation,
} from '../lib/learner-purchase.js';
import { useSdkQuery } from '../lib/query.js';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

type Dispute =
  paths['/api/v1/organizations/{organizationId}/purchase-disputes']['get']['responses'][200]['content']['application/json']['items'][number];

const disputeLabels: Record<Dispute['state'], string> = {
  warning_needs_response: 'Inquiry: response needed',
  warning_under_review: 'Inquiry under review',
  warning_closed: 'Inquiry closed',
  needs_response: 'Response needed',
  under_review: 'Under review',
  won: 'Won',
  lost: 'Lost',
  prevented: 'Prevented',
};

function disputeTone(state: Dispute['state']) {
  if (state === 'needs_response' || state === 'warning_needs_response')
    return 'danger' as const;
  if (state === 'lost') return 'danger' as const;
  if (state === 'won' || state === 'prevented') return 'success' as const;
  return state.endsWith('closed')
    ? ('neutral' as const)
    : ('attention' as const);
}

type Sale =
  paths['/api/v1/organizations/{organizationId}/purchase-payments']['get']['responses'][200]['content']['application/json']['items'][number];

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
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <EmptyState title="Finance workspace unavailable" kind="records" />
      </PageFrame>
    );
  }
  return (
    <OnlineSales
      key={`${scopeKey}:${organizationId}`}
      organizationId={organizationId}
      canRefund={session.workspace.capabilities.includes('write_finance')}
    />
  );
}

function OnlineSales({
  organizationId,
  canRefund,
}: {
  organizationId: string;
  canRefund: boolean;
}) {
  const { client, scopeKey } = useScopedSdk();
  const confirmation = useBrentwoodConfirmation();
  const reconciliation = useSdkMutation<unknown>();
  const [reconcilingId, setReconcilingId] = useState<string>();
  const headers = { 'x-becomuna-organization': organizationId };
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
  const refundable = (sales.data?.items ?? []).filter(
    (sale) => !isZeroAmount(sale.refundable),
  );

  async function reconcile(sale: Sale, refundId: string) {
    if (reconcilingId) return;
    const ok = await confirmation.ask(
      'Apply this settled refund to the invoice? When the purchase is fully refunded, the learner loses access to the offering.',
    );
    if (!ok) return;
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

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Institutional administration"
        title="Online sales"
        subtitle="Purchases paid through Becomuna hosted checkout, with refunds."
        actions={
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              void sales.refetch();
              void disputes.refetch();
            }}
          >
            Refresh
          </Button>
        }
      />
      <nav aria-label="Finance navigation" className="action-row">
        <Link to={`/organizations/${organizationId}/billing`}>Billing</Link>
      </nav>
      <Notice tone="info">
        Becomuna is the merchant of record. A refund is returned to the
        learner&apos;s original payment method by the payment provider. Once the
        provider confirms it, reconcile the refund to update the invoice and,
        for a full refund, end the learner&apos;s access.
      </Notice>
      <Panel title="Paid purchases">
        <QueryState
          loading={sales.loading ? 'Loading online sales.' : undefined}
          error={sales.error instanceof Error ? sales.error.message : undefined}
          onRetry={() => void sales.refetch()}
          isEmpty={!sales.loading && sales.data?.items.length === 0}
          empty={
            <EmptyState
              title="No online sales"
              description="Purchases paid through hosted checkout appear here."
              kind="records"
            />
          }
        >
          <ul className="workspace-list">
            {sales.data?.items.map((sale) => (
              <li key={sale.paymentId}>
                <strong>{formatPrice(sale.paid, sale.currency)}</strong>
                <StatusBadge
                  tone={sale.lineState === 'refunded' ? 'neutral' : 'success'}
                >
                  {sale.lineState}
                </StatusBadge>
                <small>
                  Paid {formatDateTime(sale.settledAt)} · Order{' '}
                  <code>{sale.orderId}</code> · Refundable{' '}
                  {formatPrice(sale.refundable, sale.currency)}
                </small>
                {sale.refunds.map((refund) => (
                  <p key={refund.refundId}>
                    Refund {formatPrice(refund.amount, sale.currency)}{' '}
                    <StatusBadge
                      tone={
                        refund.state === 'settled'
                          ? 'success'
                          : refund.state === 'pending'
                            ? 'attention'
                            : 'neutral'
                      }
                    >
                      {refund.state}
                    </StatusBadge>{' '}
                    {canRefund && pendingReconciliation(refund) ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={Boolean(reconcilingId)}
                        loading={reconcilingId === refund.refundId}
                        onClick={() => void reconcile(sale, refund.refundId)}
                      >
                        Reconcile refund
                      </Button>
                    ) : null}
                  </p>
                ))}
              </li>
            ))}
          </ul>
        </QueryState>
        <MutationNotice
          error={reconciliation.error}
          refreshError={reconciliation.refreshError}
          accepted={reconciliation.accepted ? 'Refund reconciled.' : undefined}
        />
      </Panel>
      <Panel
        title="Disputes"
        description="Chargebacks and inquiries raised with the payment provider. Respond with evidence in the provider dashboard before the due date. A dispute does not end the learner's access; a lost dispute is reconciled like a refund."
      >
        <QueryState
          loading={disputes.loading ? 'Loading disputes.' : undefined}
          error={
            disputes.error instanceof Error ? disputes.error.message : undefined
          }
          onRetry={() => void disputes.refetch()}
          isEmpty={!disputes.loading && disputes.data?.items.length === 0}
          empty={
            <EmptyState
              title="No disputes"
              description="Payment disputes on online sales appear here."
              kind="records"
            />
          }
        >
          <ul className="workspace-list">
            {disputes.data?.items.map((dispute) => (
              <li key={dispute.disputeId}>
                <strong>{formatPrice(dispute.amount, dispute.currency)}</strong>
                <StatusBadge tone={disputeTone(dispute.state)}>
                  {disputeLabels[dispute.state]}
                </StatusBadge>
                <small>
                  Reason {dispute.reason.replaceAll('_', ' ')} · Opened{' '}
                  {formatDateTime(dispute.openedAt)}
                  {dispute.evidenceDueBy && !dispute.closedAt
                    ? ` · Evidence due ${formatDateTime(dispute.evidenceDueBy)}`
                    : ''}
                  {dispute.closedAt
                    ? ` · Closed ${formatDateTime(dispute.closedAt)}`
                    : ''}{' '}
                  · Order <code>{dispute.orderId}</code> · Payment{' '}
                  <code>{dispute.paymentReference}</code>
                </small>
              </li>
            ))}
          </ul>
        </QueryState>
      </Panel>
      <SellerPayoutsPanel
        organizationId={organizationId}
        canManage={canRefund}
      />
      <SupplierPayoutsPanel organizationId={organizationId} />
      {canRefund ? (
        <Panel
          title="Refund a purchase"
          description="Requires finance authority. Leave the amount blank to refund everything still refundable."
        >
          {refundable.length ? (
            <OperationForm
              draftKey={organizationId}
              fields={[
                {
                  name: 'orderId',
                  label: 'Purchase',
                  type: 'select',
                  required: true,
                  options: refundable.map((sale) => ({
                    value: sale.orderId,
                    label: `${formatPrice(sale.refundable, sale.currency)} refundable · paid ${formatDateTime(sale.settledAt)}`,
                  })),
                },
                {
                  name: 'amount',
                  label: 'Amount (optional)',
                  description: 'Up to two decimal places.',
                },
              ]}
              submitLabel="Request refund"
              submitTone="danger"
              successLabel="Refund requested. It completes when the payment provider confirms it."
              onSubmit={async (values) => {
                const amount = formText(values.amount).trim();
                if (amount && !/^[0-9]{1,12}(\.[0-9]{1,2})?$/.test(amount))
                  throw new Error('Enter an amount such as 25 or 25.50.');
                return unwrap(
                  await client.POST('/api/v1/purchases/{orderId}/refunds', {
                    headers,
                    params: { path: { orderId: formText(values.orderId) } },
                    body: {
                      ...(amount ? { amount } : {}),
                      idempotencyKey: formText(values.idempotencyKey),
                    },
                  }),
                );
              }}
              refresh={[sales.refetch]}
              renderResult={(result) => (
                <p>
                  Refund of {formatPrice(result.amount, result.currency)} is{' '}
                  {result.state}.
                </p>
              )}
            />
          ) : (
            <EmptyState
              title="Nothing to refund"
              description="Every online sale is fully refunded or has a refund in progress."
            />
          )}
        </Panel>
      ) : null}
    </PageFrame>
  );
}
