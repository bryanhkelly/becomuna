import {
  Button,
  Field,
  Notice,
  Panel,
  QueryState,
  Select,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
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
 * are fulfilled directly. Purchase is never enrollment. */
export function PurchasePanel({
  deploymentId,
  available,
}: {
  deploymentId: string;
  available: boolean;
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
  const soldOut = prices.data?.seatsAvailable === false;
  const paid = items.some((price) => !isZeroAmount(price.amount));
  const result = purchase.result;
  return (
    <Panel
      title="Purchase"
      description="Prices are set by the offering's publisher. Payment, access and enrollment are confirmed separately."
    >
      <QueryState
        loading={prices.loading ? 'Loading prices.' : undefined}
        error={prices.error instanceof Error ? prices.error.message : undefined}
        onRetry={() => void prices.refetch()}
        isEmpty={!prices.loading && items.length === 0}
        empty={
          <Notice tone="info">
            This opportunity is not offered for purchase right now.
          </Notice>
        }
      >
        {result?.kind === 'fulfilled' ? (
          <Notice tone="success" announcement="polite">
            Access granted{beneficiary ? ' to the learner' : ''}. Continue with
            registration for a Class, or view{' '}
            <Link to="/me/settings/purchases">your purchases</Link>.
          </Notice>
        ) : result?.kind === 'redirect' ? (
          <Notice tone="info" announcement="polite">
            Opening the secure payment page.
          </Notice>
        ) : null}
        {purchase.error ? (
          <Notice tone="danger" announcement="assertive">
            {purchase.error instanceof Error
              ? purchase.error.message
              : 'The purchase could not be started.'}{' '}
            You can try again; a repeated attempt does not create a second
            charge.
          </Notice>
        ) : null}
        {dependents.data?.length ? (
          <Field
            label="Purchase for"
            description="Access goes to the person you choose. You pay and receive the receipt."
          >
            <Select
              value={beneficiary}
              disabled={purchase.pending || Boolean(result)}
              onChange={(event) => setBeneficiary(event.target.value)}
            >
              <option value="">Myself</option>
              {dependents.data.map((dependent) => (
                <option key={dependent.personId} value={dependent.personId}>
                  {`${dependent.givenName} ${dependent.familyName}`.trim()}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <ul className="workspace-list">
          {items.map((price) => (
            <li key={price.priceId}>
              <div className="card-actions">
                <StatusBadge
                  tone={isZeroAmount(price.amount) ? 'success' : 'info'}
                >
                  {formatPrice(price.amount, price.currency)}
                </StatusBadge>
              </div>
              <Button
                type="button"
                disabled={
                  !available || soldOut || purchase.pending || Boolean(result)
                }
                onClick={() => buy(price)}
              >
                {purchase.pending
                  ? 'Starting purchase…'
                  : isZeroAmount(price.amount)
                    ? 'Get access'
                    : `Pay ${formatPrice(price.amount, price.currency)}`}
              </Button>
            </li>
          ))}
        </ul>
        {paid ? (
          <p>
            <small>
              Becomuna is the merchant of record and collects payment on the
              publisher&apos;s behalf.
              {policyLinks.map((link) => (
                <span key={link.label}>
                  {' '}
                  <a href={link.href} target="_blank" rel="noreferrer">
                    {link.label}
                  </a>
                </span>
              ))}
            </small>
          </p>
        ) : null}
        {soldOut && !result ? (
          <Notice tone="attention">
            Every Class of this opportunity is full. Purchase reopens when a
            seat becomes available.
          </Notice>
        ) : null}
        {!available ? (
          <Notice tone="attention">
            Purchase opens when this opportunity is active.
          </Notice>
        ) : null}
      </QueryState>
    </Panel>
  );
}
