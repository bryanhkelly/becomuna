import type { paths } from '@becomuna/sdk';

export type DeploymentPrice =
  paths['/api/v1/deployments/{deploymentId}/prices']['get']['responses'][200]['content']['application/json']['items'][number];
export type LearnerInvoice =
  paths['/api/v1/invoices/{invoiceId}']['get']['responses'][200]['content']['application/json'];

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Exact decimal comparison; never converts money through floating point. */
export function isZeroAmount(amount: string): boolean {
  return /^0*(?:\.0*)?$/.test(amount) && amount !== '';
}

/** Display only. The server's decimal string stays authoritative. */
export function formatPrice(amount: string, currency: string): string {
  if (isZeroAmount(amount)) return 'Free';
  const match = /^(\d+)(?:\.(\d+))?$/.exec(amount);
  if (!match) return `${currency} ${amount}`;
  const fraction = (match[2] ?? '').replace(/0+$/, '');
  const shown = fraction.length <= 2 ? fraction.padEnd(2, '0') : fraction;
  const whole = (match[1] ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${currency} ${whole}.${shown}`;
}

/** Follow only an absolute HTTPS checkout destination returned by the API. */
export function checkoutDestination(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password
      ? parsed.href
      : undefined;
  } catch {
    return undefined;
  }
}

export interface PurchaseReturn {
  outcome: 'complete' | 'cancelled';
  orderId: string;
  invoiceId: string;
}

/** Read the provider return parameters; anything malformed is ignored. */
export function readPurchaseReturn(
  outcome: string | undefined,
  search: string,
): PurchaseReturn | undefined {
  const query = new URLSearchParams(search);
  const orderId = query.get('order') ?? '';
  const invoiceId = query.get('invoice') ?? '';
  if (
    (outcome !== 'complete' && outcome !== 'cancelled') ||
    !uuid.test(orderId) ||
    !uuid.test(invoiceId)
  ) {
    return undefined;
  }
  return {
    outcome,
    orderId: orderId.toLowerCase(),
    invoiceId: invoiceId.toLowerCase(),
  };
}

export type PaymentStatus = 'paid' | 'awaiting' | 'closed';

/** Paid means the ledger shows no outstanding balance after a verified
 * provider payment, not that a redirect happened. */
export function paymentStatus(invoice: LearnerInvoice): PaymentStatus {
  if (invoice.state !== 'issued') return 'closed';
  return isZeroAmount(invoice.outstanding) && !isZeroAmount(invoice.total)
    ? 'paid'
    : 'awaiting';
}

export function receiptFacts(invoice: LearnerInvoice) {
  return [
    { label: 'Total', value: formatPrice(invoice.total, invoice.currency) },
    { label: 'Paid', value: formatPrice(invoice.allocated, invoice.currency) },
    {
      label: 'Balance due',
      value: isZeroAmount(invoice.outstanding)
        ? 'None'
        : formatPrice(invoice.outstanding, invoice.currency),
    },
    { label: 'Seller', value: invoice.issuerName },
    { label: 'Invoice status', value: invoice.state },
    { label: 'Receipt reference', value: invoice.id },
  ];
}
