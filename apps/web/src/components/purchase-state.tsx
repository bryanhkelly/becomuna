import type {
  DiscoveryDetailPurchase,
  DiscoveryDetailPurchaseState,
} from '@becomuna/brentwood/pages';
import { useState, type ReactNode } from 'react';
import { unwrap } from '../lib/api.js';
import { queryView } from '../lib/page-state.js';
import {
  checkoutDestination,
  formatPrice,
  isZeroAmount,
  type DeploymentPrice,
} from '../lib/learner-purchase.js';
import { useSdkQuery } from '../lib/query.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type PurchaseOutcome =
  { kind: 'redirect'; url: string } | { kind: 'fulfilled'; orderId: string };

/** Buy access to a deployment. Paid prices continue to hosted checkout; the
 * server records payment only from verified provider evidence. Free prices
 * are fulfilled directly. Purchase is never enrollment. Owns the purchase
 * reads and command; the Brentwood discovery detail page presents them. */
export function PurchaseState({
  deploymentId,
  children,
}: {
  deploymentId: string;
  children: (purchase: DiscoveryDetailPurchase) => ReactNode;
}) {
  const { client, scopeKey } = useScopedSdk();
  const prices = useSdkQuery(
    `${scopeKey}:purchase-prices:${deploymentId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/deployments/{deploymentId}/prices', {
          signal,
          params: { path: { deploymentId } },
        }),
      ),
  );
  // A guardian may buy for a learner they hold current authority for; the
  // learner receives access and the guardian pays. The server checks the
  // authority again when the order is submitted.
  const dependents = useSdkQuery(
    `${scopeKey}:purchase-dependents`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/dependents', {
          signal,
          params: { query: { limit: 50 } },
        }),
      ).items,
  );
  const [beneficiary, setBeneficiary] = useState('');
  const purchase = useSdkMutation<PurchaseOutcome>();

  const buy = (price: DeploymentPrice) =>
    void purchase.execute(
      async (idempotencyKey) => {
        const order = unwrap(
          beneficiary
            ? await client.POST('/api/v1/guardian-purchases', {
                body: {
                  deploymentId,
                  priceId: price.priceId,
                  beneficiaryId: beneficiary,
                  idempotencyKey,
                },
              })
            : await client.POST('/api/v1/purchases', {
                body: { deploymentId, priceId: price.priceId, idempotencyKey },
              }),
        );
        if (isZeroAmount(order.unitAmount)) {
          unwrap(
            await client.POST('/api/v1/purchases/{orderId}/free-fulfillment', {
              params: { path: { orderId: order.orderId } },
              body: { idempotencyKey: `free:${idempotencyKey}` },
            }),
          );
          return { kind: 'fulfilled', orderId: order.orderId };
        }
        const checkout = unwrap(
          await client.POST('/api/v1/purchases/{orderId}/checkout', {
            params: { path: { orderId: order.orderId } },
          }),
        );
        const url = checkoutDestination(checkout.checkoutUrl);
        if (!url) throw new Error('The payment page could not be opened.');
        return { kind: 'redirect', url };
      },
      {
        intent: `${deploymentId}:${price.priceId}:${beneficiary || 'self'}`,
        onAccepted: (outcome) => {
          if (outcome.kind === 'redirect') window.location.assign(outcome.url);
        },
      },
    );

  const items = prices.data?.items ?? [];
  const policies = prices.data?.policies;
  const policyLinks = [
    { label: 'Terms', href: policies?.termsUrl },
    { label: 'Refund policy', href: policies?.refundPolicyUrl },
    { label: 'Support', href: policies?.supportUrl },
  ].filter((link): link is { label: string; href: string } =>
    Boolean(link.href),
  );
  const result = purchase.result;
  const state: DiscoveryDetailPurchaseState =
    result?.kind === 'fulfilled'
      ? { kind: 'fulfilled' }
      : result?.kind === 'redirect'
        ? { kind: 'redirecting' }
        : purchase.pending
          ? { kind: 'pending' }
          : purchase.error
            ? {
                kind: 'failed',
                detail:
                  purchase.error instanceof Error
                    ? purchase.error.message
                    : 'The purchase could not be started.',
              }
            : { kind: 'idle' };
  return children({
    prices: queryView(prices, 'Loading prices.'),
    items: items.map((price) => ({
      id: price.priceId,
      priceLabel: formatPrice(price.amount, price.currency),
      free: isZeroAmount(price.amount),
    })),
    onRetry: () => void prices.refetch(),
    beneficiaryOptions: (dependents.data ?? []).map((dependent) => ({
      value: dependent.personId,
      label: `${dependent.givenName} ${dependent.familyName}`.trim(),
    })),
    beneficiary,
    onBeneficiaryChange: setBeneficiary,
    state,
    soldOut: prices.data?.seatsAvailable === false,
    policyLinks,
    purchasesHref: '/me/settings/purchases',
    onBuy: (priceId) => {
      const price = items.find((item) => item.priceId === priceId);
      if (price) buy(price);
    },
  });
}
