import { Button, Field, Notice, Select, Stack } from '@becomuna/brentwood';
import { useState, type ReactNode } from 'react';
import { requestErrorMessage } from '../lib/api-error.js';
import { formatPrice, isZeroAmount } from '../lib/learner-purchase.js';
import type { MaterialBuyer } from '../lib/materials.js';
import { payForOrder, type PurchaseOutcome } from '../lib/purchase-checkout.js';
import { invalidateSdkResource } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

/** Buys one thing sold on its own, for the person or for their child. */
export function FamilyPurchase({
  id,
  amount,
  currency,
  buyers,
  buyerHelp,
  owned,
  children,
  bought,
  order,
  refresh,
}: {
  id: string;
  amount: string;
  currency: string;
  buyers: readonly MaterialBuyer[];
  buyerHelp: string;
  /** Shown when the person already has it. */
  owned?: ReactNode;
  children: ReactNode;
  bought: ReactNode;
  order: (command: {
    beneficiaryId?: string;
    idempotencyKey: string;
  }) => Promise<Parameters<typeof payForOrder>[1]>;
  refresh: () => Promise<void>;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [chosen, setChosen] = useState<string | undefined>(
    () => buyers[0]?.value,
  );
  // Never silently substitute a different beneficiary when the authorized list
  // changes. Require a fresh choice if the previously selected person is gone.
  const buyer = buyers.some((option) => option.value === chosen)
    ? chosen
    : undefined;
  const intent = JSON.stringify([id, buyer]);
  const purchase = useSdkMutation<PurchaseOutcome>(
    // The readback may remove an already-served beneficiary. Keep the accepted
    // receipt attached to the explicit selection, not the live choice list.
    JSON.stringify([scopeKey, id, chosen]),
  );
  const free = isZeroAmount(amount);

  const buy = () => {
    if (buyer === undefined) return;
    void purchase.execute(
      async (idempotencyKey) =>
        payForOrder(
          { client, headers },
          await order({
            ...(buyer ? { beneficiaryId: buyer } : {}),
            idempotencyKey,
          }),
          idempotencyKey,
        ),
      {
        intent,
        refresh: [
          refresh,
          ...[
            'my-materials',
            'my-tutoring',
            'my-entitlements',
            'my-purchases',
          ].map((resource) => () => invalidateSdkResource(scopeKey, resource)),
        ],
        onAccepted: (outcome) => {
          if (outcome.kind === 'redirect') window.location.assign(outcome.url);
        },
      },
    );
  };

  if (purchase.result?.kind === 'fulfilled')
    return (
      <Stack>
        <Notice tone="success" announcement="polite">
          {bought}
        </Notice>
        {purchase.refreshError ? (
          <Notice tone="attention">
            Purchase completed. Reload to refresh your access.
          </Notice>
        ) : null}
      </Stack>
    );
  return (
    <Stack>
      {children}
      {owned ? <Notice tone="info">{owned}</Notice> : null}
      {purchase.error ? (
        <Notice tone="danger" announcement="assertive">
          {requestErrorMessage(
            purchase.error,
            'The purchase could not be started.',
          )}{' '}
          Retry the same purchase to resume the existing attempt.
        </Notice>
      ) : null}
      {purchase.result?.kind === 'redirect' ? (
        <Notice tone="info">
          Your checkout is ready.{' '}
          <a href={purchase.result.url}>Continue to payment</a>.
        </Notice>
      ) : null}
      {buyers.length > 1 ||
      (buyers.length === 1 &&
        (buyers[0]?.value !== '' || buyer === undefined)) ? (
        <Field label="For" description={buyerHelp}>
          <Select
            value={buyer ?? '__choose__'}
            disabled={purchase.pending || Boolean(purchase.result)}
            onChange={(event) => setChosen(event.target.value)}
          >
            {buyer === undefined ? (
              <option value="__choose__" disabled>
                Choose who this is for
              </option>
            ) : null}
            {buyers.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {buyers.length ? (
        <Button
          type="button"
          disabled={
            buyer === undefined || purchase.pending || Boolean(purchase.result)
          }
          loading={purchase.pending}
          onClick={buy}
        >
          {free ? 'Get it free' : `Pay ${formatPrice(amount, currency)}`}
        </Button>
      ) : !owned ? (
        <Notice tone="info">
          A parent or guardian needs to buy this for you.
        </Notice>
      ) : null}
      {free ? null : (
        <p>
          Becomuna is the merchant of record and collects payment on the
          seller&apos;s behalf.
        </p>
      )}
    </Stack>
  );
}
