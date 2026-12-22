import {
  Button,
  EmptyState,
  Notice,
  Panel,
  QueryState,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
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
  useOrganizationNames,
  useSupplierPayables,
} from '../lib/curriculum-distribution-queries.js';
import { formatDateTime } from '../lib/format.js';
import { checkoutDestination, formatPrice } from '../lib/learner-purchase.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

const actionLabels = {
  invoice: ['Issue invoice', 'Issuing invoice…'],
  pay: ['Pay invoice', 'Opening payment…'],
  fulfill: ['Fulfill license', 'Fulfilling…'],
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

/** Curriculum orders the organization bought or sold, newest first, with the
 * one next step each side takes: the seller invoices and fulfills, the
 * buyer pays through hosted checkout. Finance authority only. */
export function CurriculumPurchasesPanel({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const [cursor, setCursor] = useState<string>();
  const payables = useSupplierPayables(organizationId);
  const names = useOrganizationNames(organizationId);
  const payableOrders = new Set(
    (payables.data?.items ?? []).map((payable) => payable.orderId),
  );
  const purchases = useSdkQuery(
    `${scopeKey}:curriculum-purchases:${organizationId}:${cursor || 'first'}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/curriculum-purchases',
          {
            headers: { 'x-becomuna-organization': organizationId },
            signal,
            params: {
              path: { organizationId },
              query: { limit: 50, ...(cursor ? { cursor } : {}) },
            },
          },
        ),
      ),
  );
  return (
    <Panel
      title="Curriculum purchases"
      description="Orders your organization bought or sold. The seller issues the invoice, the buyer pays it online, and the seller then fulfills the license. Becomuna pays the seller and the curriculum supplier their shares after the payout hold."
    >
      <QueryState
        loading={
          purchases.loading ? 'Loading curriculum purchases.' : undefined
        }
        error={
          purchases.error instanceof Error ? purchases.error.message : undefined
        }
        onRetry={() => void purchases.refetch()}
        isEmpty={!purchases.loading && purchases.data?.items.length === 0}
        empty={
          <EmptyState
            title="No curriculum purchases"
            description="Requests from the curriculum marketplace appear here."
            kind="records"
          />
        }
      >
        <ul className="workspace-list">
          {purchases.data?.items.map((purchase) => {
            const stage = curriculumPurchaseStage(purchase, organizationId);
            const other =
              stage.role === 'buyer'
                ? purchase.sellerOrganizationId
                : purchase.buyerOrganizationId;
            return (
              <li
                key={purchase.orderId}
                id={curriculumOrderAnchor(purchase.orderId)}
              >
                <strong>{purchase.title}</strong>{' '}
                <StatusBadge tone={stage.tone}>{stage.label}</StatusBadge>
                <p>
                  {formatPrice(purchase.unitAmount, purchase.currency)} ·{' '}
                  {stage.role === 'buyer' ? 'Bought from ' : 'Sold to '}
                  <Link to={organizationRecordLink(other).href}>
                    {names.get(other) ?? 'this organization'}
                  </Link>{' '}
                  · {formatDateTime(purchase.createdAt)}
                </p>
                {purchase.refunded && Number(purchase.refunded) > 0 ? (
                  <p>
                    Refunded {formatPrice(purchase.refunded, purchase.currency)}
                  </p>
                ) : null}
                {stage.role === 'seller' &&
                payableOrders.has(purchase.orderId) ? (
                  <p>
                    <a href={`#${supplierPayableAnchor(purchase.orderId)}`}>
                      Supplier payable
                    </a>
                  </p>
                ) : null}
                {purchase.licenseId ? (
                  <p>
                    License valid to{' '}
                    {formatDateTime(purchase.validTo, {
                      empty: 'no fixed end',
                    })}
                  </p>
                ) : null}
                {stage.action ? (
                  <PurchaseAction
                    organizationId={organizationId}
                    purchase={purchase}
                    action={stage.action}
                    onDone={() => purchases.refetch()}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
        <div className="action-row">
          <Button
            type="button"
            variant="outline"
            disabled={!cursor || purchases.loading}
            onClick={() => setCursor(undefined)}
          >
            First page
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!purchases.data?.nextCursor || purchases.loading}
            onClick={() => setCursor(purchases.data?.nextCursor || undefined)}
          >
            Next page
          </Button>
        </div>
      </QueryState>
    </Panel>
  );
}
