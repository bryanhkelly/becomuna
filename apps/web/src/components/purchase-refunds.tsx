import {
  ActionDialog,
  Button,
  Drawer,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { codeLabel } from '../lib/format.js';
import { formatPrice, pendingReconciliation } from '../lib/learner-purchase.js';
import { formText } from '../lib/operation-draft.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';
import { OperationForm } from './operation-form.js';

export interface PurchaseRefund {
  refundId: string;
  amount: string;
  state: string;
  reconciled: string;
}

/** The refunds of one payment. Finance of the seller applies each refund the
 * provider has settled to the invoice. */
export function PurchaseRefunds({
  refunds,
  currency,
  reconcile,
}: {
  refunds: readonly PurchaseRefund[];
  currency: string;
  reconcile?: { pending: boolean; onReconcile: (refundId: string) => void };
}) {
  if (!refunds.length) return null;
  return (
    <RecordList label="Refunds" presentation="plain">
      {refunds.map((refund) => (
        <RecordRow
          key={refund.refundId}
          title={`Refund ${formatPrice(refund.amount, currency)}`}
          status={
            <StatusBadge
              tone={
                refund.state === 'settled'
                  ? 'success'
                  : refund.state === 'pending'
                    ? 'attention'
                    : 'neutral'
              }
            >
              {codeLabel(refund.state)}
            </StatusBadge>
          }
          actions={
            reconcile && pendingReconciliation(refund) ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={reconcile.pending}
                onClick={() => reconcile.onReconcile(refund.refundId)}
              >
                Reconcile refund
              </Button>
            ) : undefined
          }
        />
      ))}
    </RecordList>
  );
}

/** Applies a settled refund to its invoice after finance confirms. */
export function useRefundReconciliation({
  organizationId,
  description,
  refresh,
}: {
  organizationId: string;
  description: string;
  refresh: () => Promise<void>;
}) {
  const { client, scopeKey } = useScopedSdk();
  const mutation = useSdkMutation<unknown>(
    JSON.stringify([scopeKey, organizationId]),
  );
  const [confirming, setConfirming] = useState<{
    orderId: string;
    refundId: string;
  }>();
  const reconcile = () => {
    if (!confirming) return;
    const { orderId, refundId } = confirming;
    void mutation.execute(
      async (idempotencyKey) =>
        unwrap(
          await client.POST('/api/v1/purchases/{orderId}/refund-allocations', {
            headers: { 'x-becomuna-organization': organizationId },
            params: { path: { orderId } },
            body: { refundId, idempotencyKey },
          }),
        ),
      {
        intent: `reconcile:${refundId}`,
        refresh: [refresh],
        onAccepted: () => setConfirming(undefined),
      },
    );
  };
  return {
    pending: mutation.pending,
    confirm: (orderId: string, refundId: string) =>
      setConfirming({ orderId, refundId }),
    notice: (
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
        accepted={mutation.accepted ? 'Refund reconciled.' : undefined}
      />
    ),
    dialog: (
      <ActionDialog
        open={confirming !== undefined}
        title="Reconcile refund"
        description={description}
        confirmLabel="Reconcile refund"
        pending={mutation.pending}
        onConfirm={reconcile}
        onClose={() => {
          if (!mutation.pending) setConfirming(undefined);
        }}
      />
    ),
  };
}

/** Asks how much of a purchase to send back. */
export function RefundDrawer({
  orderId,
  description,
  wholeOnly = false,
  refresh,
  onRequest,
  onClose,
}: {
  orderId: string | undefined;
  description?: string | undefined;
  /** Only everything still refundable can go back. */
  wholeOnly?: boolean;
  refresh: () => Promise<void>;
  onRequest: (
    orderId: string,
    body: { amount?: string; idempotencyKey: string },
  ) => Promise<{ state: string }>;
  onClose: () => void;
}) {
  return (
    <Drawer
      title="Refund a purchase"
      {...(description ? { description } : {})}
      open={orderId !== undefined}
      onClose={onClose}
    >
      {orderId ? (
        <OperationForm
          compact
          draftKey={orderId}
          fields={
            wholeOnly
              ? []
              : [
                  {
                    name: 'amount',
                    label: 'Amount (optional)',
                    description:
                      'Leave blank to refund everything still refundable.',
                    validate: (value) =>
                      !formText(value).trim() ||
                      /^[0-9]{1,12}(\.[0-9]{1,2})?$/.test(
                        formText(value).trim(),
                      )
                        ? undefined
                        : 'Enter an amount such as 25 or 25.50.',
                  },
                ]
          }
          submitLabel="Request refund"
          submitTone="danger"
          successLabel="Refund requested. It completes when the payment provider confirms it."
          refresh={[refresh]}
          onSubmit={async (values) => {
            const amount = formText(values['amount']).trim();
            const requested = await onRequest(orderId, {
              ...(amount ? { amount } : {}),
              idempotencyKey: values.idempotencyKey,
            });
            // Asking again with the same form returns the first answer.
            if (requested.state === 'cancelled' || requested.state === 'failed')
              throw new Error(
                'The payment provider declined this refund. Close this form and open it again to retry.',
              );
          }}
        />
      ) : null}
    </Drawer>
  );
}
