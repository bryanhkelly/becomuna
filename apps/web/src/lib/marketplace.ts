import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { formatPrice } from './learner-purchase.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import type { MarketplaceListing } from './curriculum-marketplace-purchase.js';

export type { MarketplaceListing };

/** The listings one marketplace read loads before it says more may exist. */
const listingPages = 4;

/** Where one marketplace listing opens. */
export function marketplaceListingPath(listingId: string) {
  return `/marketplace/${encodeURIComponent(listingId)}`;
}

export function listingPrice(
  listing: Pick<MarketplaceListing, 'currency' | 'unitAmount'>,
) {
  return formatPrice(listing.unitAmount, listing.currency);
}

export type MarketplaceSort = 'recommended' | 'title' | 'price';
export type MarketplacePriceFilter = '' | 'free' | 'paid';

export interface MarketplaceFilters {
  readonly query: string;
  readonly supplier: string;
  readonly price: MarketplacePriceFilter;
  readonly sort: MarketplaceSort;
}

/** Filter and order listings already loaded, as the marketplace page shows them. */
export function filterListings(
  listings: readonly MarketplaceListing[],
  { query, supplier, price, sort }: MarketplaceFilters,
): MarketplaceListing[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = listings.filter((listing) => {
    const text =
      `${listing.title} ${listing.supplierName} ${listing.distributorName}`.toLocaleLowerCase();
    const free = Number(listing.unitAmount) === 0;
    return (
      terms.every((term) => text.includes(term)) &&
      (!supplier || listing.supplierId === supplier) &&
      (!price || (price === 'free') === free)
    );
  });
  if (sort === 'title')
    return [...matches].sort((a, b) => a.title.localeCompare(b.title));
  if (sort === 'price')
    return [...matches].sort(
      (a, b) => Number(a.unitAmount) - Number(b.unitAmount),
    );
  return matches;
}

/** Each supplier once, by name, for the supplier filter. */
export function listingSuppliers(listings: readonly MarketplaceListing[]) {
  const suppliers = new Map<string, string>();
  for (const listing of listings)
    suppliers.set(listing.supplierId, listing.supplierName);
  return [...suppliers]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * The curriculum listings the selected organization may acquire. The server
 * decides eligibility and who may read them.
 */
export function useMarketplaceListings(enabled = true) {
  const { client, organizationHeaders, scopeKey, session } = useScopedSdk();
  const organizationId = session?.workspace.organizationId ?? '';
  return useSdkQuery(
    `${scopeKey}:marketplace-listings:${organizationId}:${enabled}`,
    async (signal) => {
      if (!organizationId || !enabled) return { items: [], complete: true };
      return iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/curriculum-marketplace',
              {
                headers: organizationHeaders,
                signal,
                params: {
                  path: { organizationId },
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: listingPages, signal },
      );
    },
  );
}
