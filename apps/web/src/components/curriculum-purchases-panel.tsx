import {
  Button,
  Notice,
  Panel,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import {
  type CurriculumPurchase,
  curriculumPurchaseStage,
} from '../lib/curriculum-purchases.js';
import {
  curriculumOrderAnchor,
  supplierPayableAnchor,
} from '../lib/curriculum-distribution-input.js';
import {
  useCurriculumPayments,
  useCurriculumPurchases,
  useOrganizationNames,
  useSupplierPayables,
} from '../lib/curriculum-distribution-queries.js';
import { formatDateTime } from '../lib/format.js';
import {
  checkoutDestination,
  formatPrice,
  isZeroAmount,
} from '../lib/learner-purchase.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { CollectionState } from './collection-state.js';
import {
  PurchaseRefunds,
  RefundDrawer,
  useRefundReconciliation,
} from './purchase-refunds.js';

const actionLabels = {
  invoice: ['Issue invoice', 'Issuing invoice…'],
  pay: ['Pay invoice', 'Opening payment…'],
  fulfill: ['Issue license', 'Issuing license…'],
} as const;

function PurchaseAction({
  organizationId,
  purchase,
  action,
  onDone,
}: {
  organizationId: string;
  purchase: CurriculumPurchase;
  action: 'invoice' | 'pay' | 'fulfill';
  onDone: () => void | Promise<void>;
}) {
  const { client } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const mutation = useSdkMutation<string | null>();
  const path = { organizationId, orderId: purchase.orderId };
  const run = () =>
    void mutation.execute(
      async () => {
        if (action === 'invoice') {
          unwrap(
            await client.POST('/api/v1/purchases/{orderId}/invoice', {
              headers,
              params: { path: { orderId: purchase.orderId } },
            }),
          );
          return null;
        }
        if (action === 'fulfill') {
          unwrap(
            await client.POST(
              '/api/v1/organizations/{organizationId}/curriculum-purchases/{orderId}/fulfillment',
              {
                headers,
                params: { path },
                body: {
                  lineId: purchase.lineId,
                  idempotencyKey: 'fulfill-' + purchase.orderId,
                },
              },
            ),
          );
          return null;
        }
        const checkout = unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/curriculum-purchases/{orderId}/checkout',
            { headers, params: { path } },
          ),
        );
        const url = checkoutDestination(checkout.checkoutUrl);
        if (!url) throw new Error('The payment page could not be opened.');
        return url;
      },
      {
        intent: action + ':' + purchase.orderId,
        onAccepted: (url) => {
          if (url) {
            window.location.assign(url);
            return;
          }
          return onDone();
        },
      },
    );
  const [idle, busy] = actionLabels[action];
  return (
    <>
      {mutation.error != null ? (
        <Notice tone="danger" announcement="assertive">
          {mutation.error instanceof Error
            ? mutation.error.message
            : 'The action was not completed.'}
        </Notice>
      ) : null}
      <div className="action-row">
        <Button
          type="button"
          variant={action === 'pay' ? undefined : 'secondary'}
          disabled={mutation.pending}
          loading={mutation.pending}
          onClick={run}
        >
          {mutation.pending ? busy : idle}
        </Button>
      </div>
    </>
  );
}

const sides = {
  buyer: {
    title: 'Curriculum purchases',
    description:
      'Curriculum your organization asked for. The seller invoices it, you pay online, and the seller then issues the license. A free course needs no invoice.',
    empty: 'No curriculum purchases',
    emptyDescription: 'Request one from an offer above.',
    partner: 'Bought from ',
  },
  seller: {
    title: 'Curriculum orders',
    description:
      "Orders for curriculum your organization offers. Issue the invoice, then issue the license once it is paid; for a free course you issue the license right away. A refund goes back to the buyer's payment method; once the provider confirms it, reconcile it to update the invoice. Becomuna pays you and the supplier after the payout hold.",
    empty: 'No curriculum orders',
    emptyDescription: 'Orders from other organizations appear here.',
    partner: 'Sold to ',
  },
} as const;

/** One side of the organization's curriculum orders, newest first, with the
 * one next step that side takes: the seller invoices and fulfills, the buyer
 * pays through hosted checkout. Finance reads it, with any refunds; finance
 * authority acts, and the seller's refunds a payment. */
export function CurriculumPurchasesPanel({
  organizationId,
  side,
  canAct,
  canReadPayments,
  actions,
}: {
  organizationId: string;
  side: 'buyer' | 'seller';
  canAct: boolean;
  canReadPayments: boolean;
  actions?: ReactNode;
}) {
  const purchases = useCurriculumPurchases(organizationId);
  const payables = useSupplierPayables(organizationId);
  const payments = useCurriculumPayments(organizationId, canReadPayments);
  const names = useOrganizationNames(organizationId);
  const { client } = useScopedSdk();
  const refresh = () =>
    Promise.all([
      purchases.refetch(),
      payments.refetch(),
      payables.refetch(),
    ]).then(() => undefined);
  const reconciliation = useRefundReconciliation({
    organizationId,
    description:
      'Apply this settled refund to the invoice. When the purchase is fully refunded, the buyer loses its license.',
    refresh,
  });
  const [refunding, setRefunding] = useState<string>();
  const paid = new Map(
    (payments.data?.items ?? []).map((payment) => [payment.orderId, payment]),
  );
  const refund = refunding ? paid.get(refunding) : undefined;
  const wholeOnly =
    purchases.data?.items.find((item) => item.orderId === refunding)
      ?.lineState === 'open';
  const payableOrders = new Set(
    (payables.data?.items ?? []).map((payable) => payable.orderId),
  );
  const copy = sides[side];
  const orders = (purchases.data?.items ?? [])
    .map((purchase) => ({
      purchase,
      stage: curriculumPurchaseStage(
        purchase,
        organizationId,
        paid.get(purchase.orderId),
      ),
    }))
    .filter(({ stage }) => stage.role === side);
  return (
    <Panel title={copy.title} description={copy.description} actions={actions}>
      {reconciliation.notice}
      {payments.error != null ? (
        <Notice tone="attention">
          Refunds could not be loaded, so an order may look further along than
          it is.
        </Notice>
      ) : payments.data?.complete === false ? (
        <Notice tone="attention">
          Refunds of some orders could not be loaded.
        </Notice>
      ) : null}
      <CollectionState
        query={purchases}
        itemCount={orders.length}
        loadingLabel="Loading curriculum orders."
        emptyLabel={copy.empty}
        emptyDescription={copy.emptyDescription}
        incompleteLabel="More orders exist than are shown."
      >
        <RecordList label={copy.title} presentation="plain">
          {orders.map(({ purchase, stage }) => {
            const partner =
              side === 'buyer'
                ? purchase.sellerOrganizationId
                : purchase.buyerOrganizationId;
            const payment = paid.get(purchase.orderId);
            const acts = canAct && side === 'seller';
            return (
              <RecordRow
                key={purchase.orderId}
                id={curriculumOrderAnchor(purchase.orderId)}
                title={purchase.title}
                status={
                  <StatusBadge tone={stage.tone}>{stage.label}</StatusBadge>
                }
                detail={
                  <>
                    {formatPrice(purchase.unitAmount, purchase.currency)} ·{' '}
                    {copy.partner}
                    <Link to={organizationRecordLink(partner).href}>
                      {names.get(partner) ??
                        (side === 'buyer' ? 'the seller' : 'the buyer')}
                    </Link>{' '}
                    · {formatDateTime(purchase.createdAt)}
                    {purchase.refunded && Number(purchase.refunded) > 0
                      ? ` · Refunded ${formatPrice(purchase.refunded, purchase.currency)}`
                      : null}
                    {purchase.licenseId
                      ? purchase.validTo
                        ? ` · License until ${formatDateTime(purchase.validTo)}`
                        : ' · License with no end date'
                      : null}
                    {side === 'seller' &&
                    payableOrders.has(purchase.orderId) ? (
                      <>
                        {' · '}
                        <a href={`#${supplierPayableAnchor(purchase.orderId)}`}>
                          Supplier payable
                        </a>
                      </>
                    ) : null}
                  </>
                }
                actions={
                  acts && payment && !isZeroAmount(payment.refundable) ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setRefunding(purchase.orderId)}
                    >
                      Refund
                    </Button>
                  ) : undefined
                }
              >
                {payment ? (
                  <PurchaseRefunds
                    refunds={payment.refunds}
                    currency={payment.currency}
                    {...(acts
                      ? {
                          reconcile: {
                            pending: reconciliation.pending,
                            onReconcile: (refundId: string) =>
                              reconciliation.confirm(
                                purchase.orderId,
                                refundId,
                              ),
                          },
                        }
                      : {})}
                  />
                ) : null}
                {canAct && stage.action ? (
                  <PurchaseAction
                    organizationId={organizationId}
                    purchase={purchase}
                    action={stage.action}
                    onDone={refresh}
                  />
                ) : null}
              </RecordRow>
            );
          })}
        </RecordList>
      </CollectionState>
      {reconciliation.dialog}
      <RefundDrawer
        orderId={refunding}
        description={
          refund && !isZeroAmount(refund.refundable)
            ? wholeOnly
              ? `Returns ${formatPrice(refund.refundable, refund.currency)}, the whole payment, and the license will not be issued.`
              : `Paid ${formatPrice(refund.paid, refund.currency)} on ${formatDateTime(refund.settledAt)}. Up to ${formatPrice(refund.refundable, refund.currency)} can be refunded. The buyer keeps its license until all of it is refunded.`
            : undefined
        }
        wholeOnly={wholeOnly}
        refresh={refresh}
        onRequest={async (orderId, body) =>
          unwrap(
            await client.POST(
              '/api/v1/organizations/{organizationId}/curriculum-purchases/{orderId}/refunds',
              {
                headers: { 'x-becomuna-organization': organizationId },
                params: { path: { organizationId, orderId } },
                body,
              },
            ),
          )
        }
        onClose={() => setRefunding(undefined)}
      />
    </Panel>
  );
}
