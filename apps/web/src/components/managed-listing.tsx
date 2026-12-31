import {
  Button,
  Panel,
  RecordFacts,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import {
  listingStage,
  type ManagedListing,
} from '../lib/curriculum-distribution.js';
import {
  attachableShares,
  formatShare,
  organizationLabel,
} from '../lib/curriculum-distribution-input.js';
import {
  useCurriculumPurchases,
  useOrganizationNames,
  useRevenueShares,
} from '../lib/curriculum-distribution-queries.js';
import { curriculumPurchaseStage } from '../lib/curriculum-purchases.js';
import { formatDateTime } from '../lib/format.js';
import { formatPrice } from '../lib/learner-purchase.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import type { MarketplaceAccess } from '../lib/publisher-hub.js';
import { CollectionState } from './collection-state.js';
import { CurriculumDistributionRightsPanel } from './curriculum-distribution-rights-panel.js';
import { useListingDecision } from './listing-decision.js';

/** One listing as its supplier or distributor manages it. */
export function ManagedListingRecord({
  organizationId,
  listing,
  access,
}: {
  organizationId: string;
  listing: ManagedListing;
  access: MarketplaceAccess;
}) {
  const names = useOrganizationNames(organizationId);
  const shares = useRevenueShares(
    organizationId,
    access.manage || access.readFinance,
  );
  const decision = useListingDecision(organizationId);
  const stage = listingStage(listing, organizationId);
  const supplier = stage.role === 'supplier';
  const partner = supplier ? listing.distributorId : listing.supplierId;
  /** Offered by the organization that made it, with no partner between. */
  const own = partner === organizationId;
  const agreed = attachableShares(
    shares.data?.items ?? [],
    listing.supplierId,
    listing.distributorId,
  );
  return (
    <Stack>
      <Panel
        title="Your listing"
        description={
          own
            ? 'Your organization offers this course itself. Withdrawing it stops new requests; licenses already issued stay.'
            : supplier
              ? 'Your organization supplies this curriculum; the distributor offers it to buyers.'
              : 'Your organization offers this curriculum to buyers for its supplier.'
        }
        actions={
          access.manage && stage.canAccept ? (
            <Button
              type="button"
              onClick={() => decision.ask('accept', listing)}
            >
              Accept listing
            </Button>
          ) : access.manage && stage.canWithdraw ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => decision.ask('withdraw', listing)}
            >
              Withdraw listing
            </Button>
          ) : undefined
        }
      >
        <Stack>
          {decision.view}
          <RecordFacts
            items={[
              {
                label: 'Status',
                value: (
                  <StatusBadge tone={stage.tone}>{stage.label}</StatusBadge>
                ),
              },
              ...(own
                ? []
                : [
                    {
                      label: supplier ? 'Distributor' : 'Supplier',
                      value: (
                        <Link to={organizationRecordLink(partner).href}>
                          {organizationLabel(partner, names)}
                        </Link>
                      ),
                    },
                  ]),
              ...(!own && (access.manage || access.readFinance)
                ? [
                    {
                      label: 'Revenue share in effect with this partner',
                      value: agreed.length
                        ? agreed
                            .map((share) => formatShare(share.supplierShareBps))
                            .join(', ')
                        : shares.data
                          ? 'None'
                          : 'Not loaded',
                    },
                  ]
                : []),
              ...(listing.withdrawnAt
                ? [
                    {
                      label: 'Withdrawn',
                      value: formatDateTime(listing.withdrawnAt),
                    },
                  ]
                : []),
            ]}
          />
        </Stack>
      </Panel>
      {access.readFinance && (own || !supplier) ? (
        <ListingOrders organizationId={organizationId} listing={listing} />
      ) : null}
      {supplier && !own && access.manage ? (
        <CurriculumDistributionRightsPanel
          organizationId={organizationId}
          distributorId={listing.distributorId}
          names={names}
        />
      ) : null}
    </Stack>
  );
}

function ListingOrders({
  organizationId,
  listing,
}: {
  organizationId: string;
  listing: ManagedListing;
}) {
  const purchases = useCurriculumPurchases(organizationId);
  const names = useOrganizationNames(organizationId);
  const orders = (purchases.data?.items ?? []).filter(
    (purchase) =>
      purchase.listingId === listing.listingId &&
      purchase.sellerOrganizationId === organizationId,
  );
  return (
    <Panel title="Orders for this listing">
      <CollectionState
        query={purchases}
        itemCount={orders.length}
        loadingLabel="Loading orders."
        emptyLabel="No orders yet"
        incompleteLabel="More orders may exist."
      >
        <RecordList label="Orders for this listing" presentation="plain">
          {orders.map((purchase) => {
            const at = curriculumPurchaseStage(purchase, organizationId);
            return (
              <RecordRow
                key={purchase.orderId}
                title={organizationLabel(purchase.buyerOrganizationId, names)}
                detail={`${formatPrice(purchase.unitAmount, purchase.currency)} · ${formatDateTime(purchase.createdAt)}`}
                status={<StatusBadge tone={at.tone}>{at.label}</StatusBadge>}
              />
            );
          })}
        </RecordList>
      </CollectionState>
    </Panel>
  );
}
