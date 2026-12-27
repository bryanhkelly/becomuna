import {
  curriculumPurchaseStage,
  type CurriculumPurchase,
} from './curriculum-purchases.js';
import {
  listingStage,
  payableStage,
  revenueShareStage,
  type ManagedListing,
  type RevenueShare,
  type SupplierPayable,
} from './curriculum-distribution.js';

export const marketplaceSections = ['browse', 'publisher'] as const;
export const publisherViews = ['overview', 'listings', 'sales'] as const;
export type PublisherView = (typeof publisherViews)[number];

/** Where the Publisher hub, or one of its views, opens. */
export function publisherHubPath(view: PublisherView = 'overview'): string {
  return view === 'overview'
    ? '/marketplace?section=publisher'
    : `/marketplace?section=publisher&view=${view}`;
}

/** Shown in a workspace limited to one site: licenses and listings belong to
 * the whole organization, and the server opens them only to roles over it. */
export const organizationWideMarketplace =
  'The Marketplace covers your whole organization, and you are working in one site. Switch to the organization, or ask someone who manages it.';

/** What a person may do in the Marketplace for the selected organization. */
export function marketplaceAccess(capabilities: readonly string[]) {
  const can = (name: string) => capabilities.includes(name);
  const access = {
    manage: can('manage_organization'),
    // A proposal names a wholesale price, which only finance may read.
    propose: can('manage_organization') && can('write_finance'),
    listings: can('manage_organization') || can('write_catalog'),
    readFinance: can('read_finance') || can('write_finance'),
    writeFinance: can('write_finance'),
    onlineSales: can('read_finance'),
  };
  return { ...access, open: access.listings || access.readFinance };
}

export interface PublisherRecords {
  organizationId: string;
  listings: readonly ManagedListing[];
  shares: readonly RevenueShare[];
  purchases: readonly CurriculumPurchase[];
  payables: readonly SupplierPayable[];
  disputes: readonly { state: string }[];
  onlineSales: readonly {
    paid: string;
    currency: string;
    refunds: readonly { amount: string; state: string }[];
  }[];
  supplierPayouts: number;
  payoutAccount: boolean;
}

const sold = (records: PublisherRecords) =>
  records.purchases.filter(
    (purchase) => purchase.sellerOrganizationId === records.organizationId,
  );

/** Whether the organization sells, or has started setting up to sell. */
export function sellsAnything(records: PublisherRecords): boolean {
  return (
    records.payoutAccount ||
    records.supplierPayouts > 0 ||
    records.listings.length > 0 ||
    records.shares.length > 0 ||
    records.payables.length > 0 ||
    records.onlineSales.length > 0 ||
    sold(records).length > 0
  );
}

export interface PublisherTask {
  id: string;
  text: string;
  view: PublisherView;
}

const count = (total: number, one: string, many: string) =>
  total === 1 ? `1 ${one}` : `${total} ${many}`;

/** What waits on this organization, never on its partners or buyers. */
export function publisherTasks(records: PublisherRecords): PublisherTask[] {
  const { organizationId } = records;
  const orders = sold(records).map(
    (purchase) => curriculumPurchaseStage(purchase, organizationId).action,
  );
  const tasks: [string, number, string, string, PublisherView][] = [
    [
      'listings',
      records.listings.filter(
        (listing) => listingStage(listing, organizationId).canAccept,
      ).length,
      'proposed listing to accept',
      'proposed listings to accept',
      'listings',
    ],
    [
      'shares',
      records.shares.filter(
        (share) =>
          share.decision === 'proposed' &&
          revenueShareStage(share, organizationId).role === 'distributor',
      ).length,
      'revenue share to decide',
      'revenue shares to decide',
      'listings',
    ],
    [
      'invoices',
      orders.filter((action) => action === 'invoice').length,
      'order to invoice',
      'orders to invoice',
      'sales',
    ],
    [
      'fulfillment',
      orders.filter((action) => action === 'fulfill').length,
      'paid order to fulfill',
      'paid orders to fulfill',
      'sales',
    ],
    [
      'payables',
      records.payables.filter(
        (payable) => payableStage(payable, organizationId).review !== null,
      ).length,
      'supplier payable to review',
      'supplier payables to review',
      'sales',
    ],
    [
      'disputes',
      records.disputes.filter(
        ({ state }) =>
          state === 'needs_response' || state === 'warning_needs_response',
      ).length,
      'dispute to answer',
      'disputes to answer',
      'sales',
    ],
  ];
  return tasks.flatMap(([id, total, one, many, view]) =>
    total > 0 ? [{ id, text: count(total, one, many), view }] : [],
  );
}

/** Listings someone still has to act on: this organization or its partner. */
export function waitingListings(
  listings: readonly ManagedListing[],
): ManagedListing[] {
  return listings.filter(
    (listing) => listing.agreementState === 'draft' && !listing.withdrawnAt,
  );
}

/** Decimal amounts added per currency, exactly. */
export function totalsByCurrency(
  amounts: readonly { amount: string; currency: string }[],
): { currency: string; amount: string }[] {
  const places = 6;
  const totals = new Map<string, bigint>();
  for (const { amount, currency } of amounts) {
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(amount);
    if (!match) continue;
    const digits = `${match[2]}${(match[3] ?? '').slice(0, places).padEnd(places, '0')}`;
    const value = BigInt(digits) * (match[1] ? -1n : 1n);
    totals.set(currency, (totals.get(currency) ?? 0n) + value);
  }
  return [...totals].map(([currency, total]) => {
    const digits = String(total < 0n ? -total : total).padStart(
      places + 1,
      '0',
    );
    return {
      currency,
      amount: `${total < 0n ? '-' : ''}${digits.slice(0, -places)}.${digits.slice(-places)}`,
    };
  });
}

/** The four facts the Overview leads with. Sales are net of refunds. */
export function publisherTotals(records: PublisherRecords) {
  const orders = sold(records);
  return {
    activeListings: records.listings.filter(
      (listing) =>
        listing.listingState === 'listed' && listing.withdrawnAt === null,
    ).length,
    licensesSold: orders.filter((purchase) => purchase.licenseId !== null)
      .length,
    curriculumSales: totalsByCurrency(
      orders.flatMap((purchase) =>
        purchase.netAllocated === null
          ? []
          : [{ amount: purchase.netAllocated, currency: purchase.currency }],
      ),
    ),
    programSales: totalsByCurrency(
      records.onlineSales.flatMap((sale) => [
        { amount: sale.paid, currency: sale.currency },
        ...sale.refunds
          .filter((refund) => refund.state === 'settled')
          .map((refund) => ({
            amount: `-${refund.amount}`,
            currency: sale.currency,
          })),
      ]),
    ),
  };
}
