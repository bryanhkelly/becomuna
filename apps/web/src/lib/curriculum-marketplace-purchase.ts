import type { paths } from '@becomuna/sdk';
import { formatPrice } from './learner-purchase.js';

export type MarketplaceListing =
  paths['/api/v1/organizations/{organizationId}/curriculum-marketplace']['get']['responses'][200]['content']['application/json']['items'][number];

type PurchaseOperation =
  paths['/api/v1/organizations/{organizationId}/curriculum-purchases']['post'];

export type MarketplaceOrder =
  PurchaseOperation['responses'][200]['content']['application/json'];

export function marketplacePurchaseBody(
  listing: Pick<MarketplaceListing, 'listingId' | 'priceId'>,
  idempotencyKey: string,
): PurchaseOperation['requestBody']['content']['application/json'] {
  return {
    agreementId: listing.listingId,
    priceId: listing.priceId,
    idempotencyKey,
  };
}

export function curriculumPurchaseFacts(order: MarketplaceOrder) {
  return [
    {
      label: 'Price',
      value: formatPrice(order.unitAmount, order.currency),
    },
    { label: 'Order reference', value: order.orderId },
  ];
}
