import type { paths } from '@becomuna/sdk';
import { pendingReconciliation } from './learner-purchase.js';

export type CurriculumPurchase =
  paths['/api/v1/organizations/{organizationId}/curriculum-purchases']['get']['responses'][200]['content']['application/json']['items'][number];

/** What was paid online for one curriculum order, and its refunds. */
export type CurriculumPayment =
  paths['/api/v1/organizations/{organizationId}/curriculum-purchase-payments']['get']['responses'][200]['content']['application/json']['items'][number];

/** The one next step this organization can take on a purchase. */
export type CurriculumPurchaseAction = 'invoice' | 'pay' | 'fulfill' | null;

export interface CurriculumPurchaseStage {
  role: 'buyer' | 'seller';
  label: string;
  tone: 'success' | 'attention' | 'info' | 'neutral' | 'danger';
  action: CurriculumPurchaseAction;
}

const zero = (value: string | null) =>
  value === null || /^-?0(?:\.0+)?$/.test(value);

/** Where a curriculum purchase stands for the organization viewing it, and
 * its next step. The server decides every step; this only chooses which one
 * to offer. The seller invoices and fulfills; the buyer pays. A payment on its
 * way back, or returned before the license was issued, ends the steps. */
export function curriculumPurchaseStage(
  purchase: CurriculumPurchase,
  organizationId: string,
  payment?: CurriculumPayment,
): CurriculumPurchaseStage {
  const role =
    purchase.buyerOrganizationId === organizationId ? 'buyer' : 'seller';
  const seller = role === 'seller';
  const free = zero(purchase.unitAmount);
  if (purchase.orderState === 'cancelled') {
    return { role, label: 'Cancelled', tone: 'neutral', action: null };
  }
  if (
    purchase.lineState === 'refunded' ||
    (!zero(purchase.refunded) && zero(purchase.netAllocated))
  ) {
    return { role, label: 'Refunded', tone: 'neutral', action: null };
  }
  if (purchase.lineState === 'fulfilled') {
    return purchase.licenseEffective
      ? { role, label: 'License active', tone: 'success', action: null }
      : {
          role,
          label: 'License not currently effective',
          tone: 'attention',
          action: null,
        };
  }
  if (purchase.paymentReady) {
    return seller
      ? {
          role,
          label: free ? 'Ready to fulfill' : 'Paid · ready to fulfill',
          tone: 'attention',
          action: 'fulfill',
        }
      : {
          role,
          label: free ? 'Awaiting the license' : 'Paid · awaiting the license',
          tone: 'info',
          action: null,
        };
  }
  if (
    payment?.refunds.some(
      ({ state, amount, reconciled }) =>
        state === 'pending' ||
        pendingReconciliation({ state, amount, reconciled }),
    )
  ) {
    return { role, label: 'Refund in progress', tone: 'info', action: null };
  }
  if (!purchase.invoiceId) {
    return seller && !free && purchase.orderState === 'submitted'
      ? {
          role,
          label: 'Requested · invoice to issue',
          tone: 'attention',
          action: 'invoice',
        }
      : {
          role,
          label: 'Requested · awaiting the seller',
          tone: 'info',
          action: null,
        };
  }
  if (
    purchase.invoiceState === 'issued' &&
    !zero(purchase.invoiceOutstanding)
  ) {
    const unpaid = zero(purchase.grossAllocated);
    return seller
      ? {
          role,
          label: 'Invoiced · awaiting payment',
          tone: 'info',
          action: null,
        }
      : {
          role,
          label: unpaid ? 'Invoice due' : 'Payment in review',
          tone: unpaid ? 'attention' : 'info',
          action: unpaid ? 'pay' : null,
        };
  }
  return { role, label: 'In review', tone: 'info', action: null };
}
