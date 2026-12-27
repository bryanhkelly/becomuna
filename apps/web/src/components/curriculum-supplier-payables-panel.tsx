import {
  ActionDialog,
  DirectoryTable,
  EmptyState,
  Notice,
  Panel,
  StatusBadge,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import {
  payableStage,
  type PayableReview,
  type SupplierPayable,
} from '../lib/curriculum-distribution.js';
import {
  curriculumOrderAnchor,
  organizationLabel,
  supplierPayableAnchor,
} from '../lib/curriculum-distribution-input.js';
import { useSupplierPayables } from '../lib/curriculum-distribution-queries.js';
import { queryView } from '../lib/page-state.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';

const money = (amount: string, currency: string) => {
  const [whole = '0', fraction = ''] = amount.replace(/^-/, '').split('.');
  const cents = fraction.replace(/0+$/, '').padEnd(2, '0');
  return `${amount.startsWith('-') ? '-' : ''}${currency} ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${cents}`;
};

const reviewCopy: Record<
  PayableReview,
  { action: string; description: string; accepted: string }
> = {
  approve: {
    action: 'Approve payable',
    description:
      'Approve the supplier’s share for payout. Becomuna pays the supplier when the sale’s payout is released.',
    accepted: 'Payable approved.',
  },
  reconcile: {
    action: 'Reconcile refund',
    description:
      'A refund reduced the earned share. Correct the approved amount; a zero share cancels the payable.',
    accepted: 'Payable reconciled.',
  },
  recalculate: {
    action: 'Recalculate share',
    description:
      'Recalculate the supplier’s share from the payment and settled refunds before approving it.',
    accepted: 'Payable recalculated.',
  },
};

/** The supplier's share of each curriculum sale. The distributor's finance
 * team reviews it; the supplier sees what it has earned. */
export function CurriculumSupplierPayablesPanel({
  organizationId,
  names,
  canReview,
}: {
  organizationId: string;
  names: ReadonlyMap<string, string>;
  canReview: boolean;
}) {
  const { client } = useScopedSdk();
  const payables = useSupplierPayables(organizationId);
  const review = useSdkMutation<unknown>();
  const [pending, setPending] = useState<{
    payable: SupplierPayable;
    action: PayableReview;
  } | null>(null);
  const [last, setLast] = useState<PayableReview>('approve');
  const headers = { 'x-becomuna-organization': organizationId };

  const confirm = () => {
    if (!pending) return;
    const { payable, action } = pending;
    setLast(action);
    const ids = { orderId: payable.orderId, paymentId: payable.paymentId };
    void review.execute(
      async (idempotencyKey) =>
        action === 'recalculate'
          ? unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/curriculum-supplier-payables/accrual',
                { headers, params: { path: { organizationId } }, body: ids },
              ),
            )
          : unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/curriculum-supplier-payables/{payableId}/review',
                {
                  headers,
                  params: {
                    path: { organizationId, payableId: payable.payableId },
                  },
                  body: {
                    ...ids,
                    action,
                    expectedAmount: payable.expectedAmount,
                    idempotencyKey,
                  },
                },
              ),
            ),
      {
        intent: `${action}:${payable.payableId}:${payable.expectedAmount}`,
        refresh: [payables.refetch],
        onAccepted: () => setPending(null),
      },
    );
  };

  const columns: DirectoryColumn<SupplierPayable>[] = [
    {
      id: 'curriculum',
      title: 'Curriculum',
      render: (row) => (
        <span id={supplierPayableAnchor(row.orderId)}>{row.title}</span>
      ),
    },
    {
      id: 'partner',
      title: 'Partner',
      render: (row) => {
        const supplier = row.supplierId === organizationId;
        const partner = supplier ? row.distributorId : row.supplierId;
        return (
          <>
            {supplier ? 'Sold by ' : 'Supplied by '}
            <Link to={organizationRecordLink(partner).href}>
              {organizationLabel(partner, names)}
            </Link>
          </>
        );
      },
    },
    {
      id: 'order',
      title: 'Order',
      render: (row) =>
        row.distributorId === organizationId ? (
          <a href={`#${curriculumOrderAnchor(row.orderId)}`}>View order</a>
        ) : (
          'Sold by the distributor'
        ),
    },
    {
      id: 'collected',
      title: 'Net collected',
      align: 'end',
      render: (row) => money(row.netCollected, row.currency),
    },
    {
      id: 'amount',
      title: 'Supplier share',
      align: 'end',
      render: (row) =>
        row.amount === row.expectedAmount ||
        Number(row.amount) === Number(row.expectedAmount)
          ? money(row.amount, row.currency)
          : `${money(row.amount, row.currency)} (earned ${money(row.expectedAmount, row.currency)})`,
    },
    {
      id: 'status',
      title: 'Status',
      render: (row) => {
        const stage = payableStage(row, organizationId);
        return <StatusBadge tone={stage.tone}>{stage.label}</StatusBadge>;
      },
    },
  ];
  const copy = reviewCopy[pending?.action ?? 'approve'];
  return (
    <Panel
      title="Supplier payables"
      description="The curriculum supplier’s share of each paid sale, after refunds. The selling organization approves it; Becomuna then pays the supplier. Paid shares appear under Supplier payouts."
    >
      <MutationNotice
        error={review.error}
        refreshError={review.refreshError}
        accepted={review.accepted ? reviewCopy[last].accepted : undefined}
      />
      <DirectoryTable
        label="Supplier payables"
        caption="Supplier shares of curriculum sales"
        rows={payables.data?.items ?? []}
        rowKey={(row) => row.payableId}
        rowLabel={(row) => row.title}
        columns={columns}
        state={queryView(payables, 'Loading supplier payables.')}
        onRetry={() => void payables.refetch()}
        empty={
          <EmptyState
            title="No supplier payables"
            description="Paid sales of supplied curriculum appear here once the supplier’s share is recorded."
            kind="records"
          />
        }
        rowActionsPresentation="menu"
        rowActions={(['approve', 'reconcile', 'recalculate'] as const).map(
          (action) => ({
            id: action,
            label: reviewCopy[action].action,
            allowed: (row: SupplierPayable) =>
              canReview && payableStage(row, organizationId).review === action,
            onClick: (row: SupplierPayable) =>
              setPending({ payable: row, action }),
          }),
        )}
      />
      {payables.data && !payables.data.complete ? (
        <Notice tone="attention">Additional payables may exist.</Notice>
      ) : null}
      <ActionDialog
        open={pending !== null}
        title={copy.action}
        description={
          pending
            ? `${pending.payable.title}: earned share ${money(pending.payable.expectedAmount, pending.payable.currency)}. ${copy.description}`
            : copy.description
        }
        confirmLabel={copy.action}
        pending={review.pending}
        onConfirm={confirm}
        onClose={() => {
          if (!review.pending) setPending(null);
        }}
      />
    </Panel>
  );
}
