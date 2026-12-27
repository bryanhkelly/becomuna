import { unwrap } from './api.js';
import { checkoutDestination, isZeroAmount } from './learner-purchase.js';
import type { useScopedSdk } from './use-scoped-sdk.js';

export type PurchaseOutcome =
  { kind: 'redirect'; url: string } | { kind: 'fulfilled'; orderId: string };

/** The step after any personal order: a free one is given at once, a paid one
 * continues to hosted checkout. Only verified provider evidence records payment. */
export async function payForOrder(
  {
    client,
    headers,
  }: Pick<ReturnType<typeof useScopedSdk>, 'client' | 'headers'>,
  order: { orderId: string; unitAmount: string },
  idempotencyKey: string,
): Promise<PurchaseOutcome> {
  const params = { path: { orderId: order.orderId } };
  if (isZeroAmount(order.unitAmount)) {
    unwrap(
      await client.POST('/api/v1/purchases/{orderId}/free-fulfillment', {
        headers,
        params,
        body: { idempotencyKey: `free:${idempotencyKey}` },
      }),
    );
    return { kind: 'fulfilled', orderId: order.orderId };
  }
  const checkout = unwrap(
    await client.POST('/api/v1/purchases/{orderId}/checkout', {
      headers,
      params,
    }),
  );
  const url = checkoutDestination(checkout.checkoutUrl);
  if (!url) throw new Error('The payment page could not be opened.');
  return { kind: 'redirect', url };
}
