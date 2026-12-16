import type { paths } from '@becomuna/sdk';
import { unwrap, type createApi } from './api.js';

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

export async function submitMarketplacePurchase(
  client: ReturnType<typeof createApi>,
  headers: { 'x-becomuna-organization'?: string },
  organizationId: string,
  listing: MarketplaceListing,
  idempotencyKey: string,
): Promise<MarketplaceOrder> {
  return unwrap(
    await client.POST(
      '/api/v1/organizations/{organizationId}/curriculum-purchases',
      {
        headers,
        params: { path: { organizationId } },
        body: marketplacePurchaseBody(listing, idempotencyKey),
      },
    ),
  );
}

export function curriculumPurchaseFacts(order: MarketplaceOrder) {
  return [
    { label: 'Order status', value: order.state },
    { label: 'Unit price', value: order.currency + ' ' + order.unitAmount },
    { label: 'Order reference', value: order.orderId },
    { label: 'Order line', value: order.lineId },
    { label: 'Course version', value: order.courseVersionId },
    { label: 'Price reference', value: order.priceId },
  ];
}
