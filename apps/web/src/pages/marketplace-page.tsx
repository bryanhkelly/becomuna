import { useAddressNames } from '../lib/use-address-name.js';
import { Button, EmptyState } from '@becomuna/brentwood';
import {
  DiscoveryCollection,
  DiscoveryPage as BrentwoodDiscoveryPage,
} from '@becomuna/brentwood/pages';
import { useMemo, useState } from 'react';
import {
  MarketplaceListingCard,
  MarketplaceListingTable,
} from '../components/marketplace-cards.js';
import { useCollectionViewMode } from '../lib/collection-view-mode.js';
import { collectionView } from '../lib/collection-view.js';
import {
  filterListings,
  listingSuppliers,
  useMarketplaceListings,
  type MarketplaceFilters,
  type MarketplacePriceFilter,
  type MarketplaceSort,
} from '../lib/marketplace.js';

const initial: MarketplaceFilters = {
  query: '',
  supplier: '',
  price: '',
  sort: 'recommended',
};

/** Curriculum other organizations offer to the selected organization. */
export function MarketplacePage() {
  const listings = useMarketplaceListings();
  const [filters, setFilters] = useState(initial);
  const items = listings.data?.items ?? [];
  useAddressNames(listings.data?.items, 'listingId');
  const shown = useMemo(() => filterListings(items, filters), [items, filters]);
  const suppliers = useMemo(() => listingSuppliers(items), [items]);
  const [view, setView] = useCollectionViewMode('marketplace');

  return (
    <BrentwoodDiscoveryPage
      frameId="main-content"
      title="Marketplace"
      subtitle="Curriculum other organizations offer to yours. Opening a listing shows its terms; a listing is not a purchase."
      actions={
        <Button
          type="button"
          variant="secondary"
          onClick={() => void listings.refetch()}
        >
          Refresh
        </Button>
      }
      state={collectionView(
        listings,
        items.length,
        'Loading the marketplace.',
        'More listings may exist beyond what was loaded.',
        'The marketplace could not be loaded.',
      )}
      onRetry={() => void listings.refetch().catch(() => undefined)}
      empty={
        <EmptyState
          kind="first-use"
          title="Nothing in the marketplace yet"
          description="Curriculum appears here when another organization offers it to yours."
        />
      }
    >
      <DiscoveryCollection
        title="Curriculum"
        view={{
          value: view,
          onValueChange: setView,
          list: <MarketplaceListingTable listings={shown} />,
        }}
        search={{
          query: filters.query,
          onQueryChange: (query) => setFilters({ ...filters, query }),
          searchLabel: 'Find curriculum',
          searchPlaceholder: 'Title or publisher',
          filters: [
            {
              id: 'supplier',
              label: 'Publisher',
              value: filters.supplier,
              allLabel: 'Any publisher',
              options: suppliers,
            },
            {
              id: 'price',
              label: 'Price',
              value: filters.price,
              allLabel: 'Any price',
              options: [
                { value: 'free', label: 'Free' },
                { value: 'paid', label: 'Paid' },
              ],
            },
          ],
          onFilterChange: (id, value) =>
            setFilters(
              id === 'price'
                ? { ...filters, price: value as MarketplacePriceFilter }
                : { ...filters, supplier: value },
            ),
          sort: {
            label: 'Sort',
            value: filters.sort,
            options: [
              { value: 'recommended', label: 'Recommended' },
              { value: 'title', label: 'Title' },
              { value: 'price', label: 'Price, low to high' },
            ],
            onValueChange: (sort) =>
              setFilters({ ...filters, sort: sort as MarketplaceSort }),
          },
          resultCount: shown.length,
          resultCountLabel: (count) =>
            count === 1 ? '1 curriculum' : `${count} curriculums`,
          clearLabel: 'Clear filters',
          onClear: () => setFilters(initial),
          filtersLabel: 'Filters',
          filtersDialogLabel: 'Filter curriculum',
          showResultsLabel: (count) =>
            count === 1 ? 'Show 1 result' : `Show ${count} results`,
        }}
        empty={
          <EmptyState
            kind="matches"
            presentation="region"
            title="No curriculum matches"
            description="Change or clear the filters."
          />
        }
      >
        {shown.map((listing) => (
          <MarketplaceListingCard key={listing.listingId} listing={listing} />
        ))}
      </DiscoveryCollection>
    </BrentwoodDiscoveryPage>
  );
}
