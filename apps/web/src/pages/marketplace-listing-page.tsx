import { useAddressName } from '../lib/use-address-name.js';
import { Button, Notice, Panel } from '@becomuna/brentwood';
import {
  CourseProfilePage,
  type CourseProfilePageProps,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ManagedListingRecord } from '../components/managed-listing.js';
import { MarketplacePurchase } from '../components/marketplace-purchase.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { listingStage } from '../lib/curriculum-distribution.js';
import {
  useHeldLicenses,
  useManagedListings,
} from '../lib/curriculum-distribution-queries.js';
import { formatDateTime } from '../lib/format.js';
import { listingPrice, useMarketplaceListings } from '../lib/marketplace.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import {
  organizationWideMarketplace,
  publisherHubPath,
} from '../lib/publisher-hub.js';
import { useMarketplaceAccess } from '../lib/marketplace-access.js';

/**
 * One marketplace listing, found in the marketplace read or among the
 * listings the organization supplies or distributes: there is no separate
 * listing read, so any other listing is reported as unavailable.
 */
export function MarketplaceListingPage() {
  const { listingId = '' } = useParams();
  const permission = useMarketplaceAccess();
  const { access, organizationId } = permission;
  const listings = useMarketplaceListings(access.browse);
  const [tab, setTab] = useState('overview');
  const listing = listings.data?.items.find(
    (item) => item.listingId.toLowerCase() === listingId.toLowerCase(),
  );
  const managed = useManagedListings(
    organizationId,
    Boolean(organizationId) && access.listings,
  );
  const own = managed.data?.items.find(
    (item) => item.listingId.toLowerCase() === listingId.toLowerCase(),
  );
  const licenses = useHeldLicenses(organizationId);
  const held = licenses.data?.items.some(
    (item) =>
      item.licenseEffective &&
      item.courseVersionId === listing?.courseVersionId,
  );
  const title = listing?.title ?? own?.title;
  useAddressName(listingId, title);
  const stage = own ? listingStage(own, organizationId) : undefined;
  const back = own
    ? { to: publisherHubPath('listings'), label: 'Back to your listings' }
    : { to: '/marketplace', label: 'Back to the marketplace' };

  const state: CourseProfilePageProps['state'] = permission.loading
    ? { kind: 'loading', message: 'Loading the listing.' }
    : permission.error
      ? {
          kind: 'error',
          message: requestErrorMessage(
            permission.error,
            'The marketplace could not be loaded.',
          ),
        }
      : !access.browse
        ? { kind: 'restricted', message: organizationWideMarketplace }
        : listing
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
                      <Link
                        to={organizationRecordLink(listing.supplierId).href}
                      >
                        {listing.supplierName}
                      </Link>
                    ),
                  },
                  {
                    label: 'Offered by',
                    value: (
                      <Link
                        to={organizationRecordLink(listing.distributorId).href}
                      >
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
          : own && stage
            ? {
                kind: 'ready',
                record: {
                  name: own.title,
                  subtitle: 'Your listing',
                  status: { label: stage.label, tone: stage.tone },
                  facts: [
                    { label: 'Version', value: String(own.revision) },
                    { label: 'Price', value: listingPrice(own) },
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
              : listings.data && (managed.data || managed.error != null)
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
      onRetry={() => {
        void permission.refetch();
        void listings.refetch();
        void managed.refetch();
      }}
      breadcrumbs={
        <>
          <Link to="/marketplace">Marketplace</Link>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">{title ?? 'Listing'}</span>
        </>
      }
      actions={
        <Button asChild variant="outline">
          <Link to={back.to}>{back.label}</Link>
        </Button>
      }
      {...(own
        ? {
            overviewContent: (
              <ManagedListingRecord
                organizationId={organizationId}
                listing={own}
                access={access}
              />
            ),
          }
        : listing
          ? {
              overviewContent: (
                <Panel
                  title={
                    held
                      ? 'Your organization has this course'
                      : Number(listing.unitAmount) === 0
                        ? 'Get this course'
                        : 'Buy this curriculum'
                  }
                  description={
                    held
                      ? 'Its license is active. To use it, choose Use in a class next to it under Licensed curriculum.'
                      : Number(listing.unitAmount) === 0
                        ? 'Your organization can use the course as soon as its owner issues the license.'
                        : 'Your organization can use the course once it is paid and the seller has issued the license.'
                  }
                >
                  {held ? (
                    <Button asChild>
                      <Link to="/marketplace">Open licensed curriculum</Link>
                    </Button>
                  ) : access.order ? (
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
