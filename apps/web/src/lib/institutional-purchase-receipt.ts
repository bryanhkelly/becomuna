import type { paths } from '@becomuna/sdk';

type Purchase =
  paths['/api/v1/institutional-purchases']['post']['responses'][200]['content']['application/json'];

export function institutionalPurchaseFacts(order: Purchase) {
  return [
    { label: 'Order status', value: order.state },
    { label: 'Quantity', value: String(order.quantity) },
    { label: 'Unit price', value: order.currency + ' ' + order.unitAmount },
    { label: 'Order reference', value: order.orderId },
    { label: 'Order line', value: order.lineId },
    { label: 'Offering version', value: order.offeringVersionId },
    { label: 'Price reference', value: order.priceId },
  ];
}
