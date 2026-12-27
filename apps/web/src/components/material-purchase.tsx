import {
  Button,
  Drawer,
  Field,
  Notice,
  Select,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { requestErrorMessage } from '../lib/api-error.js';
import { unwrap } from '../lib/api.js';
import { formatPrice, isZeroAmount } from '../lib/learner-purchase.js';
import { materialBuyers, type Material } from '../lib/materials.js';
import { payForOrder, type PurchaseOutcome } from '../lib/purchase-checkout.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

const purchases = '/me/settings/purchases';

/** Buys one downloadable file, for the person or for their child. */
function MaterialPurchase({
  material,
  refresh,
}: {
  material: Material;
  refresh: () => Promise<void>;
}) {
  const { client } = useScopedSdk();
  const buyers = materialBuyers(material);
  const [chosen, setChosen] = useState<string>();
  const buyer = chosen ?? buyers[0]?.value;
  const purchase = useSdkMutation<PurchaseOutcome>();
  const free = isZeroAmount(material.amount);
  const price = formatPrice(material.amount, material.currency);

  const buy = () =>
    void purchase.execute(
      async (idempotencyKey) => {
        const order = unwrap(
          await client.POST('/api/v1/materials/{materialId}/purchases', {
            params: { path: { materialId: material.materialId } },
            body: {
              priceId: material.priceId,
              ...(buyer ? { beneficiaryId: buyer } : {}),
              idempotencyKey,
            },
          }),
        );
        return payForOrder(client, order, idempotencyKey);
      },
      {
        intent: `${material.materialId}:${material.priceId}:${buyer || 'self'}`,
        refresh: [refresh],
        onAccepted: (outcome) => {
          if (outcome.kind === 'redirect') window.location.assign(outcome.url);
        },
      },
    );

  if (purchase.result?.kind === 'fulfilled')
    return (
      <Notice tone="success" announcement="polite">
        It is ready to download from <Link to={purchases}>your purchases</Link>.
      </Notice>
    );
  return (
    <Stack>
      <p>{material.description}</p>
      <p>
        Sold by {material.sellerName}. It is a file to download, for personal
        use.
      </p>
      {material.owned ? (
        <Notice tone="info">
          You already have this. Download it from{' '}
          <Link to={purchases}>your purchases</Link>.
        </Notice>
      ) : null}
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
        <Field
          label="For"
          description="They can download it. You pay, and can download it too."
        >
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
          {free ? 'Get it free' : `Pay ${price}`}
        </Button>
      ) : !material.owned ? (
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

export function MaterialPurchaseDrawer({
  material,
  onClose,
  refresh,
}: {
  material: Material | undefined;
  onClose: () => void;
  refresh: () => Promise<void>;
}) {
  return (
    <Drawer
      title={material?.title ?? 'Material'}
      open={material !== undefined}
      onClose={onClose}
    >
      {material ? (
        <MaterialPurchase
          key={material.materialId}
          material={material}
          refresh={refresh}
        />
      ) : null}
    </Drawer>
  );
}
