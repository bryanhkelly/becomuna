import { momentOfInput } from './calendar-time.js';
import type { PurchaseReceiptDetails } from '@becomuna/brentwood/pages';
import type { paths } from '@becomuna/sdk';
import { formatDate } from './format.js';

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
  return isZeroAmount(amount) ? 'Free' : formatAmount(amount, currency);
}

/** An amount of money, where nothing is 0.00 and not a free price. */
export function formatAmount(amount: string, currency: string): string {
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
    { label: 'Paid', value: formatAmount(invoice.allocated, invoice.currency) },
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

/** Brentwood receipt view of the authoritative invoice ledger. */
export function purchaseReceiptDetails(
  invoice: LearnerInvoice,
): PurchaseReceiptDetails {
  return {
    status: paymentStatus(invoice),
    ...(invoice.issuedAt ? { issuedAt: formatDate(invoice.issuedAt) } : {}),
    total: formatPrice(invoice.total, invoice.currency),
    paid: formatAmount(invoice.allocated, invoice.currency),
    ...(isZeroAmount(invoice.outstanding)
      ? {}
      : { balanceDue: formatPrice(invoice.outstanding, invoice.currency) }),
    seller: invoice.issuerName,
    invoiceState: invoice.state,
    reference: invoice.id,
    lines: invoice.lines.map((line) => ({
      id: line.id,
      ...(line.description ? { description: line.description } : {}),
      amount:
        line.amount === null
          ? null
          : formatPrice(line.amount, invoice.currency),
    })),
  };
}

export type OfferingPrice =
  paths['/api/v1/organizations/{organizationId}/offering-versions/{offeringVersionId}/prices']['get']['responses'][200]['content']['application/json']['items'][number];

export const checkoutCurrencies = ['USD', 'CAD', 'EUR', 'GBP', 'AUD'] as const;

/** Normalize a publisher-entered amount without floating point. */
export function priceAmountInput(value: string): string {
  const amount = value.trim();
  if (!/^[0-9]{1,12}(\.[0-9]{1,2})?$/.test(amount))
    throw new Error('Enter an amount such as 49 or 49.99.');
  return amount;
}

/** Interpret a datetime-local value in the viewer's zone; blank means now. */
export function priceInstant(value: string, label: string): string | null {
  if (!value.trim()) return null;
  const date = momentOfInput(value);
  if (!date) throw new Error(`Choose a valid ${label}.`);
  return date.toISOString();
}

export function offeringPriceState(
  price: Pick<OfferingPrice, 'validFrom' | 'validTo'>,
  now = Date.now(),
): 'scheduled' | 'current' | 'retired' {
  if (price.validTo && Date.parse(price.validTo) <= now) return 'retired';
  if (price.validFrom && Date.parse(price.validFrom) > now) return 'scheduled';
  return 'current';
}

/** A provider-settled refund not yet fully applied to the invoice. */
export function pendingReconciliation(refund: {
  state: string;
  amount: string;
  reconciled: string;
}): boolean {
  if (refund.state !== 'settled') return false;
  const scale = (value: string) => {
    const [whole = '0', fraction = ''] = value.split('.');
    return BigInt(whole + fraction.padEnd(6, '0').slice(0, 6));
  };
  return scale(refund.reconciled) < scale(refund.amount);
}
