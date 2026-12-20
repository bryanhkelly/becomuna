import type { paths } from '@becomuna/sdk';

type Json<P extends keyof paths> = paths[P] extends {
  get: {
    responses: { 200: { content: { 'application/json': infer J } } };
  };
}
  ? J
  : never;
type Item<P extends keyof paths> =
  Json<P> extends { items: readonly (infer T)[] } ? T : never;

export type ManagedListing =
  Item<'/api/v1/organizations/{organizationId}/curriculum-listings'>;
export type RevenueShare =
  Item<'/api/v1/organizations/{organizationId}/curriculum-revenue-shares'>;
export type SupplierPayable =
  Item<'/api/v1/organizations/{organizationId}/curriculum-supplier-payables'>;

export type StageTone = 'success' | 'attention' | 'info' | 'neutral' | 'danger';

/** The side this organization holds in a supplier/distributor record. */
export type DistributionRole = 'supplier' | 'distributor';

export interface ListingStage {
  role: DistributionRole;
  label: string;
  tone: StageTone;
  /** The distributor accepts a proposed listing; either side withdraws an accepted one. */
  canAccept: boolean;
  canWithdraw: boolean;
}

/** Where a curriculum listing stands for the organization viewing it. The
 * server decides every transition; this only chooses which one to offer. */
export function listingStage(
  listing: ManagedListing,
  organizationId: string,
): ListingStage {
  const role: DistributionRole =
    listing.supplierId === organizationId ? 'supplier' : 'distributor';
  const base = { role, canAccept: false, canWithdraw: false };
  if (listing.withdrawnAt || listing.listingState === 'withdrawn')
    return { ...base, label: 'Withdrawn', tone: 'neutral' };
  if (listing.agreementState === 'draft')
    return role === 'distributor'
      ? {
          ...base,
          label: 'Proposed · awaiting your acceptance',
          tone: 'attention',
          canAccept: true,
        }
      : { ...base, label: 'Proposed · awaiting the distributor', tone: 'info' };
  if (listing.agreementState === 'active')
    return listing.listingState === 'listed'
      ? { ...base, label: 'Listed', tone: 'success', canWithdraw: true }
      : {
          ...base,
          label: 'Accepted · not currently available',
          tone: 'attention',
          canWithdraw: true,
        };
  return { ...base, label: readable(listing.agreementState), tone: 'neutral' };
}

export type ShareDecision = 'accepted' | 'rejected' | 'withdrawn';

export interface ShareStage {
  role: DistributionRole;
  label: string;
  tone: StageTone;
  decisions: readonly ShareDecision[];
}

/** The distributor accepts or rejects a proposal; the supplier may withdraw
 * its own. A decided revision is final; new terms are a new revision. */
export function revenueShareStage(
  share: RevenueShare,
  organizationId: string,
): ShareStage {
  const role: DistributionRole =
    share.supplierId === organizationId ? 'supplier' : 'distributor';
  if (share.decision === 'proposed')
    return role === 'distributor'
      ? {
          role,
          label: 'Proposed · awaiting your decision',
          tone: 'attention',
          decisions: ['accepted', 'rejected'],
        }
      : {
          role,
          label: 'Proposed · awaiting the distributor',
          tone: 'info',
          decisions: ['withdrawn'],
        };
  if (share.decision === 'accepted')
    return share.effective
      ? { role, label: 'In effect', tone: 'success', decisions: [] }
      : {
          role,
          label: 'Accepted · not in effect',
          tone: 'neutral',
          decisions: [],
        };
  return {
    role,
    label: share.decision === 'rejected' ? 'Rejected' : 'Withdrawn',
    tone: 'neutral',
    decisions: [],
  };
}

/** `recalculate` re-accrues a pending payable from the current payment and
 * refunds; `approve` and `reconcile` are finance reviews. */
export type PayableReview = 'approve' | 'reconcile' | 'recalculate';

export interface PayableStage {
  role: DistributionRole;
  label: string;
  tone: StageTone;
  review: PayableReview | null;
}

/** The distributor's finance team approves a reconciled pending payable, or
 * corrects an unpaid approval after a refund reduced the earned share. The
 * supplier reads its earnings. */
export function payableStage(
  payable: SupplierPayable,
  organizationId: string,
): PayableStage {
  const role: DistributionRole =
    payable.supplierId === organizationId ? 'supplier' : 'distributor';
  const seller = role === 'distributor';
  const amount = Number(payable.amount);
  const expected = Number(payable.expectedAmount);
  const at = (label: string, tone: StageTone, review: PayableReview | null) =>
    ({ role, label, tone, review }) as const;
  switch (payable.state) {
    case 'paid':
      return at('Paid', 'success', null);
    case 'cancelled':
      return at('Cancelled', 'neutral', null);
    case 'approved':
      return seller && amount > expected
        ? at('Approved · refund to reconcile', 'attention', 'reconcile')
        : at('Approved · awaiting payout', 'info', null);
    case 'pending':
      if (amount !== expected)
        return at(
          'Pending · amount changed',
          'attention',
          seller ? 'recalculate' : null,
        );
      if (payable.reconciliationRequired || amount <= 0)
        return at('Pending · needs reconciliation', 'attention', null);
      return seller
        ? at('Pending · ready to approve', 'attention', 'approve')
        : at('Pending · awaiting distributor approval', 'info', null);
    default:
      return at(readable(payable.state), 'neutral', null);
  }
}

function readable(code: string) {
  const text = code.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
