import {
  Button,
  CurriculumCard,
  DirectoryTable,
  EmptyState,
} from '@becomuna/brentwood';
import { DiscoveryCollection } from '@becomuna/brentwood/pages';
import { Link, useNavigate } from 'react-router-dom';
import { requestErrorMessage } from '../lib/api-error.js';
import {
  listingPrice,
  marketplaceListingPath,
  useMarketplaceListings,
  type MarketplaceListing,
} from '../lib/marketplace.js';
import { formatDateTime } from '../lib/format.js';
import { useMarketplaceAccess } from '../lib/marketplace-access.js';

/** One curriculum listing as a card that opens its marketplace page. */
export function MarketplaceListingCard({
  listing,
}: {
  listing: MarketplaceListing;
}) {
  return (
    <CurriculumCard
      title={listing.title}
      href={marketplaceListingPath(listing.listingId)}
      provider={{ name: listing.supplierName }}
      status={{ label: 'Available to license', tone: 'info' }}
      revision={listing.revision}
      price={listingPrice(listing)}
      updated={
        listing.licenseValidTo
          ? 'License through ' + formatDateTime(listing.licenseValidTo)
          : 'No fixed license end'
      }
      actionLabel="View listing"
    />
  );
}

function licenseTerm(listing: MarketplaceListing) {
  return listing.licenseValidTo
    ? 'Through ' + formatDateTime(listing.licenseValidTo)
    : 'No fixed end';
}

/** Marketplace listings as a table, the list view of the same cards. */
export function MarketplaceListingTable({
  listings,
}: {
  listings: readonly MarketplaceListing[];
}) {
  const navigate = useNavigate();
  return (
    <DirectoryTable
      label="Curriculum listings"
      caption={
        listings.length === 1 ? '1 listing' : `${listings.length} listings`
      }
      rows={listings}
      rowKey={(row) => row.listingId}
      rowLabel={(row) => row.title}
      columns={[
        {
          id: 'title',
          title: 'Curriculum',
          render: (row) => (
            <Link to={marketplaceListingPath(row.listingId)}>{row.title}</Link>
          ),
        },
        {
          id: 'supplier',
          title: 'Publisher',
          render: (row) => row.supplierName,
        },
        {
          id: 'version',
          title: 'Version',
          render: (row) => String(row.revision),
        },
        { id: 'price', title: 'Price', render: (row) => listingPrice(row) },
        { id: 'license', title: 'License', render: licenseTerm },
      ]}
      rowActionsPresentation="menu"
      rowActions={[
        {
          id: 'open',
          label: 'View listing',
          allowed: () => true,
          onClick: (row) =>
            void navigate(marketplaceListingPath(row.listingId)),
        },
      ]}
    />
  );
}

/** How many listings the channel shows before "Browse marketplace". */
const channelSize = 6;

/**
 * The marketing channel shown as the second row of Curriculum and Programs:
 * curriculum from the marketplace the organization may acquire. It stays
 * quiet when the organization cannot read the marketplace.
 */
export function AvailableCurriculums() {
  const { access } = useMarketplaceAccess();
  return access.browse ? <AvailableRow /> : null;
}

function AvailableRow() {
  const listings = useMarketplaceListings();
  const items = listings.data?.items ?? [];
  const failed = listings.error != null && listings.data === undefined;
  return (
    <DiscoveryCollection
      title="Available curriculums"
      description={
        <>
          From the marketplace.{' '}
          <Link to="/marketplace">Browse the marketplace</Link>
        </>
      }
      {...(listings.loading && !listings.data
        ? { loading: 'Loading available curriculum.' }
        : {})}
      {...(failed
        ? {
            error: requestErrorMessage(
              listings.error,
              'The marketplace could not be loaded.',
            ),
            onRetry: () => void listings.refetch(),
          }
        : {})}
      empty={
        <EmptyState
          kind="first-use"
          presentation="region"
          title="No curriculum available yet"
          description="Curriculum other organizations offer to yours will appear here."
          actions={
            <Button asChild variant="secondary">
              <Link to="/marketplace">Open the marketplace</Link>
            </Button>
          }
        />
      }
    >
      {items.slice(0, channelSize).map((listing) => (
        <MarketplaceListingCard key={listing.listingId} listing={listing} />
      ))}
    </DiscoveryCollection>
  );
}
