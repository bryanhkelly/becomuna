import {
  Button,
  DiscoveryCollection,
  EmptyState,
  EntityCard,
  ProductIcon,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { requestErrorMessage } from '../lib/api-error.js';
import {
  listingPrice,
  marketplaceListingPath,
  useMarketplaceListings,
  type MarketplaceListing,
} from '../lib/marketplace.js';
import { formatDateTime } from '../lib/format.js';

/** One curriculum listing as a card that opens its marketplace page. */
export function MarketplaceListingCard({
  listing,
}: {
  listing: MarketplaceListing;
}) {
  return (
    <EntityCard
      title={listing.title}
      href={marketplaceListingPath(listing.listingId)}
      openLabel={'View ' + listing.title}
      eyebrow="Curriculum"
      subtitle={listing.supplierName}
      leading={<ProductIcon name="class" />}
      facts={[
        { label: 'Price', value: listingPrice(listing) },
        { label: 'Version', value: String(listing.revision) },
        {
          label: 'License',
          value: formatDateTime(listing.licenseValidTo, {
            empty: 'No fixed end',
          }),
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
