import {
  Button,
  Notice,
  Panel,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import type { ReactNode } from 'react';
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
  useCurriculumPurchases,
  useOrganizationNames,
  useSupplierPayables,
} from '../lib/curriculum-distribution-queries.js';
import { formatDateTime } from '../lib/format.js';
import { checkoutDestination, formatPrice } from '../lib/learner-purchase.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { CollectionState } from './collection-state.js';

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
      'Curriculum your organization asked to buy. The seller invoices it, you pay online, and the seller then issues the license.',
    empty: 'No curriculum purchases',
    emptyDescription: 'Request one from an offer above.',
    partner: 'Bought from ',
  },
  seller: {
    title: 'Curriculum orders',
    description:
      'Orders for curriculum your organization offers. Issue the invoice, then issue the license once it is paid. Becomuna pays you and the supplier after the payout hold.',
    empty: 'No curriculum orders',
    emptyDescription: 'Orders from other organizations appear here.',
    partner: 'Sold to ',
  },
} as const;

/** One side of the organization's curriculum orders, newest first, with the
 * one next step that side takes: the seller invoices and fulfills, the buyer
 * pays through hosted checkout. Finance reads it; finance authority acts. */
export function CurriculumPurchasesPanel({
  organizationId,
  side,
  canAct,
  actions,
}: {
  organizationId: string;
  side: 'buyer' | 'seller';
  canAct: boolean;
  actions?: ReactNode;
}) {
  const purchases = useCurriculumPurchases(organizationId);
  const payables = useSupplierPayables(organizationId);
  const names = useOrganizationNames(organizationId);
  const payableOrders = new Set(
    (payables.data?.items ?? []).map((payable) => payable.orderId),
  );
  const copy = sides[side];
  const orders = (purchases.data?.items ?? [])
    .map((purchase) => ({
      purchase,
      stage: curriculumPurchaseStage(purchase, organizationId),
    }))
    .filter(({ stage }) => stage.role === side);
  return (
    <Panel title={copy.title} description={copy.description} actions={actions}>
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
                      ? ` · License valid to ${formatDateTime(purchase.validTo, { empty: 'no fixed end' })}`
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
              >
                {canAct && stage.action ? (
                  <PurchaseAction
                    organizationId={organizationId}
                    purchase={purchase}
                    action={stage.action}
                    onDone={() => purchases.refetch()}
                  />
                ) : null}
              </RecordRow>
            );
          })}
        </RecordList>
      </CollectionState>
    </Panel>
  );
}
