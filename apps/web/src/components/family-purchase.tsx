import { Button, Field, Notice, Select, Stack } from '@becomuna/brentwood';
import { useState, type ReactNode } from 'react';
import { requestErrorMessage } from '../lib/api-error.js';
import { formatPrice, isZeroAmount } from '../lib/learner-purchase.js';
import type { MaterialBuyer } from '../lib/materials.js';
import { payForOrder, type PurchaseOutcome } from '../lib/purchase-checkout.js';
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
  const { client, headers } = useScopedSdk();
  const [chosen, setChosen] = useState<string>();
  const buyer = chosen ?? buyers[0]?.value;
  const purchase = useSdkMutation<PurchaseOutcome>();
  const free = isZeroAmount(amount);

  const buy = () =>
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
        intent: `${id}:${buyer || 'self'}`,
        refresh: [refresh],
        onAccepted: (outcome) => {
          if (outcome.kind === 'redirect') window.location.assign(outcome.url);
        },
      },
    );

  if (purchase.result?.kind === 'fulfilled')
    return (
      <Notice tone="success" announcement="polite">
        {bought}
      </Notice>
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
          You can try again; a repeated attempt does not create a second charge.
        </Notice>
      ) : null}
      {buyers.length > 1 || (buyers.length === 1 && buyers[0]?.value !== '') ? (
        <Field label="For" description={buyerHelp}>
          <Select
            value={buyer ?? ''}
            disabled={purchase.pending || Boolean(purchase.result)}
            onChange={(event) => setChosen(event.target.value)}
          >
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
          disabled={purchase.pending || Boolean(purchase.result)}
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
