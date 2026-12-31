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

/** Shown in a site workspace of someone who does not lead that site. */
export const organizationWideMarketplace =
  'The Marketplace is for people who lead a site or manage the organization. Switch to the organization, or ask someone who manages it.';

/** What a person whose role covers the organization may do in its Marketplace. */
export function marketplaceAccess(capabilities: readonly string[]) {
  const can = (name: string) => capabilities.includes(name);
  const readFinance = can('read_finance') || can('write_finance');
  const access = {
    manage: can('manage_organization'),
    // A proposal names a wholesale price, which only finance may read.
    propose: can('manage_organization') && can('write_finance'),
    listings: can('manage_organization') || can('write_catalog'),
    sellMaterials: can('write_catalog') && can('write_finance'),
    readFinance,
    writeFinance: can('write_finance'),
    onlineSales: can('read_finance'),
    browse: true,
    order: can('write_finance'),
    purchases: readFinance,
    hub: true,
  };
  return { ...access, open: access.listings || access.readFinance };
}

export type MarketplaceAccess = ReturnType<typeof marketplaceAccess>;

/** What the leader of one site may do there, as the server answers it: only
 * the leader of an organization's one open site also sells for it. Money
 * stays with finance. */
export function siteMarketplaceAccess(may: {
  canBrowse: boolean;
  canOrder: boolean;
  canSell: boolean;
}): MarketplaceAccess {
  return {
    manage: may.canSell,
    propose: false,
    sellMaterials: false,
    listings: may.canSell,
    readFinance: false,
    writeFinance: false,
    onlineSales: false,
    browse: may.canBrowse,
    order: may.canOrder,
    purchases: may.canOrder,
    hub: may.canSell,
    open: may.canBrowse,
  };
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
  materials: number;
  tutoring: number;
}

const sold = (records: PublisherRecords) =>
  records.purchases.filter(
    (purchase) => purchase.sellerOrganizationId === records.organizationId,
  );

/** Whether the organization sells, or has started setting up to sell. */
export function sellsAnything(records: PublisherRecords): boolean {
  return (
    records.payoutAccount ||
    records.materials > 0 ||
    records.tutoring > 0 ||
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
      'order waiting for its license',
      'orders waiting for their license',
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
