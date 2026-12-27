import { useAddressName } from '../lib/use-address-name.js';
import { Button, Notice, Panel } from '@becomuna/brentwood';
import {
  CourseProfilePage,
  type CourseProfilePageProps,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { MarketplacePurchase } from '../components/curriculum-marketplace-directory.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { formatDateTime } from '../lib/format.js';
import { listingPrice, useMarketplaceListings } from '../lib/marketplace.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { useSession } from '../lib/session.js';

/**
 * One marketplace listing, found in the marketplace read: there is no
 * separate listing read, so a listing the organization cannot acquire is
 * reported as unavailable rather than shown.
 */
export function MarketplaceListingPage() {
  const { listingId = '' } = useParams();
  const { session } = useSession();
  const listings = useMarketplaceListings();
  const [tab, setTab] = useState('overview');
  const listing = listings.data?.items.find(
    (item) => item.listingId.toLowerCase() === listingId.toLowerCase(),
  );
  const organizationId = session?.workspace.organizationId ?? '';
  useAddressName(listingId, listing?.title);
  const canPurchase =
    session?.workspace.capabilities.includes('write_finance') ?? false;

  const state: CourseProfilePageProps['state'] = listing
    ? {
        kind: 'ready',
        record: {
          name: listing.title,
          subtitle: listing.supplierName,
          status: { label: listingPrice(listing), tone: 'neutral' },
          facts: [
            {
              label: 'Publisher',
              value: (
                <Link to={organizationRecordLink(listing.supplierId).href}>
                  {listing.supplierName}
                </Link>
              ),
            },
            {
              label: 'Offered by',
              value: (
                <Link to={organizationRecordLink(listing.distributorId).href}>
                  {listing.distributorName}
                </Link>
              ),
            },
            { label: 'Version', value: String(listing.revision) },
            { label: 'Price', value: listingPrice(listing) },
            {
              label: 'License ends',
              value: formatDateTime(listing.licenseValidTo, {
                empty: 'No fixed end',
              }),
            },
          ],
        },
      }
    : listings.error != null && listings.data === undefined
      ? {
          kind: 'error',
          message: requestErrorMessage(
            listings.error,
            'The marketplace could not be loaded.',
          ),
        }
      : listings.data
        ? {
            kind: 'restricted',
            message:
              'This listing is not available to your organization, or it was withdrawn.',
          }
        : { kind: 'loading', message: 'Loading the listing.' };

  return (
    <CourseProfilePage
      frameId="main-content"
      state={state}
      selectedTab={tab}
      onTabChange={setTab}
      onRetry={() => void listings.refetch()}
      breadcrumbs={
        <>
          <Link to="/marketplace">Marketplace</Link>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">{listing?.title ?? 'Listing'}</span>
        </>
      }
      actions={
        <Button asChild variant="outline">
          <Link to="/marketplace">Back to the marketplace</Link>
        </Button>
      }
      {...(listing
        ? {
            overviewContent: (
              <Panel
                title="Acquire this curriculum"
                description="A purchase request gives your organization a license once payment and fulfillment complete."
              >
                {canPurchase ? (
                  <MarketplacePurchase
                    key={listing.listingId + ':' + listing.priceId}
                    organizationId={organizationId}
                    listing={listing}
                  />
                ) : (
                  <Notice tone="info">
                    Requesting a purchase needs finance permission in your
                    organization. Ask someone who manages its purchasing.
                  </Notice>
                )}
              </Panel>
            ),
          }
        : {})}
    />
  );
}
