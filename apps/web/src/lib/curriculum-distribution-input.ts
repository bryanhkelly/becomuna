import { momentOfInput } from './calendar-time.js';
import type { RevenueShare } from './curriculum-distribution.js';

/** A supplier share entered as a percentage, in basis points (0 to 10000). */
export function shareBasisPoints(percent: string): number {
  const text = percent.trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text))
    throw new Error('Enter a share such as 30 or 12.5.');
  const bps = Math.round(Number(text) * 100);
  if (bps > 10000) throw new Error('The share cannot exceed 100%.');
  return bps;
}

/** Basis points as a percentage, without trailing zeros. */
export function formatShare(bps: number): string {
  return `${Number((bps / 100).toFixed(2))}%`;
}

/** An optional future end time from a `datetime-local` value. */
export function optionalFutureInstant(
  value: string,
  label: string,
  now = new Date(),
): string | null {
  const text = value.trim();
  if (!text) return null;
  const date = momentOfInput(text);
  if (!date) throw new Error(`Enter a valid ${label}.`);
  if (date <= now) throw new Error(`The ${label} must be in the future.`);
  return date.toISOString();
}

/** A partner's name where this session can read it, otherwise a short
 * identifier the person can match against the organization record. */
export function organizationLabel(
  id: string,
  names: ReadonlyMap<string, string>,
): string {
  return names.get(id) ?? `Organization ${id.slice(0, 8)}`;
}

/** Accepted outgoing organization relationships: the partners this supplier
 * can propose revenue shares, listings and distribution rights to. */
export function distributionPartners(
  affiliations: readonly {
    id: string;
    state: string;
    sourceKind: string;
    sourceId: string | null;
    targetKind: string;
    targetId: string | null;
  }[],
  organizationId: string,
): { relationshipId: string; organizationId: string }[] {
  return affiliations.flatMap((item) =>
    item.state === 'accepted' &&
    item.sourceKind === 'organization' &&
    item.sourceId === organizationId &&
    item.targetKind === 'organization' &&
    item.targetId &&
    item.targetId !== organizationId
      ? [{ relationshipId: item.id, organizationId: item.targetId }]
      : [],
  );
}

/** Revenue shares a supplier can attach to a listing for one distributor. */
export function attachableShares(
  shares: readonly RevenueShare[],
  supplierId: string,
  distributorId: string,
): RevenueShare[] {
  return shares.filter(
    (share) =>
      share.effective &&
      share.decision === 'accepted' &&
      share.supplierId === supplierId &&
      share.distributorId === distributorId,
  );
}

/** The in-page anchor of a curriculum order on Purchasing and licensing, so
 * an order and its supplier payable link to each other. */
export function curriculumOrderAnchor(orderId: string): string {
  return `curriculum-order-${orderId}`;
}

/** The in-page anchor of the supplier payable on a curriculum order. */
export function supplierPayableAnchor(orderId: string): string {
  return `supplier-payable-${orderId}`;
}
