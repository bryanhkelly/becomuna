import { useAddressNames } from '../lib/use-address-name.js';
import { ContentTabs, EmptyState, Notice, Stack } from '@becomuna/brentwood';
import {
  DiscoveryCollection,
  DiscoveryPage as BrentwoodDiscoveryPage,
} from '@becomuna/brentwood/pages';
import { useMemo, useState } from 'react';
import {
  MarketplaceListingCard,
  MarketplaceListingTable,
} from '../components/marketplace-cards.js';
import { HeldCurriculum } from '../components/held-curriculum.js';
import { PublisherHub } from '../components/publisher-hub.js';
import { useCollectionViewMode } from '../lib/collection-view-mode.js';
import { queryFailure } from '../lib/collection-view.js';
import {
  filterListings,
  listingSuppliers,
  useMarketplaceListings,
  type MarketplaceFilters,
  type MarketplacePriceFilter,
  type MarketplaceSort,
} from '../lib/marketplace.js';
import {
  type MarketplaceAccess,
  marketplaceSections,
  organizationWideMarketplace,
} from '../lib/publisher-hub.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { useMarketplaceAccess } from '../lib/marketplace-access.js';
import { useSession } from '../lib/session.js';
import { useUrlChoice } from '../lib/url-state.js';

const initial: MarketplaceFilters = {
  query: '',
  supplier: '',
  price: '',
  sort: 'recommended',
};

/** Curriculum other organizations offer, what this organization has bought,
 * and, apart from it, what this organization sells. */
export function MarketplacePage() {
  const { scopeKey } = useSession();
  const [section, setSection] = useUrlChoice(
    'section',
    marketplaceSections,
    'browse',
  );
  const { access, organizationId, loading, error, refetch } =
    useMarketplaceAccess();
  const props = { organizationId, access };
  return (
    <BrentwoodDiscoveryPage
      frameId="main-content"
      title="Marketplace"
      subtitle={
        access.hub
          ? 'Find curriculum for your organization, and manage what it sells.'
          : 'Find curriculum for your organization.'
      }
      {...(loading
        ? {
            state: {
              kind: 'loading' as const,
              message: 'Loading the Marketplace.',
            },
          }
        : error
          ? {
              state: {
                kind: 'error' as const,
                message: requestErrorMessage(
                  error,
                  'The marketplace could not be loaded.',
                ),
              },
              onRetry: () => void refetch(),
            }
          : access.browse
            ? {}
            : {
                state: {
                  kind: 'restricted' as const,
                  message: organizationWideMarketplace,
                },
              })}
    >
      <ContentTabs
        key={`${scopeKey}:${organizationId}`}
        label="Marketplace"
        selected={access.hub ? section : 'browse'}
        onChange={(id) => {
          const next = marketplaceSections.find((item) => item === id);
          if (next) setSection(next);
        }}
        tabs={[
          {
            id: 'browse',
            label: 'Browse',
            content:
              section === 'browse' || !access.hub ? (
                <Browse {...props} />
              ) : null,
          },
          ...(access.hub
            ? [
                {
                  id: 'publisher',
                  label: 'Publisher hub',
                  content:
                    section === 'publisher' ? (
                      <PublisherHub {...props} />
                    ) : null,
                },
              ]
            : []),
        ]}
      />
    </BrentwoodDiscoveryPage>
  );
}

function Browse({
  organizationId,
  access,
}: {
  organizationId: string;
  access: MarketplaceAccess;
}) {
  const listings = useMarketplaceListings();
  const [filters, setFilters] = useState(initial);
  const items = listings.data?.items ?? [];
  useAddressNames(listings.data?.items, 'listingId');
  const shown = useMemo(() => filterListings(items, filters), [items, filters]);
  const suppliers = useMemo(() => listingSuppliers(items), [items]);
  const [view, setView] = useCollectionViewMode('marketplace');
  const failure = queryFailure(
    listings,
    'The marketplace could not be loaded.',
  );

  return (
    <Stack>
      {listings.data?.complete === false ? (
        <Notice tone="attention">
          More offers may exist beyond what was loaded.
        </Notice>
      ) : null}
      <DiscoveryCollection
        title="Curriculum offered to you"
        description="Opening an offer shows its terms; an offer is not a purchase."
        {...(listings.loading && !listings.data
          ? { loading: 'Loading the marketplace.' }
          : {})}
        {...(failure
          ? {
              error: failure,
              onRetry: () => void listings.refetch().catch(() => undefined),
            }
          : {})}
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
          items.length ? (
            <EmptyState
              kind="matches"
              presentation="region"
              title="No curriculum matches"
              description="Change or clear the filters."
            />
          ) : (
            <EmptyState
              kind="first-use"
              presentation="region"
              title="Nothing in the marketplace yet"
              description="Curriculum appears here when another organization offers it to yours."
            />
          )
        }
      >
        {shown.map((listing) => (
          <MarketplaceListingCard key={listing.listingId} listing={listing} />
        ))}
      </DiscoveryCollection>
      <HeldCurriculum organizationId={organizationId} access={access} />
    </Stack>
  );
}
