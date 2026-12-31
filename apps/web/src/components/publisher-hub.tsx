import { organizationSectionPath } from '../lib/organization-sections.js';
import {
  Button,
  ContentTabs,
  Drawer,
  EmptyState,
  Link as TextLink,
  Notice,
  Panel,
  QueryState,
  RecordFacts,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { requestErrorMessage } from '../lib/api-error.js';
import { listingStage } from '../lib/curriculum-distribution.js';
import { organizationLabel } from '../lib/curriculum-distribution-input.js';
import {
  useCurriculumPurchases,
  useDistributionPartners,
  useManagedListings,
  useOrganizationNames,
  useRevenueShares,
  useSupplierPayables,
} from '../lib/curriculum-distribution-queries.js';
import { formatPrice } from '../lib/learner-purchase.js';
import { marketplaceListingPath } from '../lib/marketplace.js';
import { useOrganizationMaterials } from '../lib/materials.js';
import { useOrganizationTutoring } from '../lib/tutoring.js';
import { useOnlineSales } from '../lib/online-sales-queries.js';
import {
  publisherHubPath,
  publisherTasks,
  publisherTotals,
  publisherViews,
  sellsAnything,
  waitingListings,
  type MarketplaceAccess,
  type PublisherRecords,
} from '../lib/publisher-hub.js';
import { useUrlChoice } from '../lib/url-state.js';
import { CurriculumFreeOfferDrawer } from './curriculum-free-offer.js';
import { CurriculumListingProposal } from './curriculum-listing-proposal.js';
import { CurriculumListingsPanel } from './curriculum-listings-panel.js';
import { CurriculumPurchasesPanel } from './curriculum-purchases-panel.js';
import { CurriculumRevenueSharesPanel } from './curriculum-revenue-shares-panel.js';
import { CurriculumSupplierPayablesPanel } from './curriculum-supplier-payables-panel.js';
import { OrganizationMaterials } from './organization-materials.js';
import { OrganizationTutoring } from './organization-tutoring.js';
import {
  DisputesPanel,
  OnlineSalesPanel,
  PayoutSetupButton,
  PayoutsPanel,
} from './online-sales.js';

type Access = MarketplaceAccess;
type HubProps = { organizationId: string; access: Access };

const viewLabels = {
  overview: 'Overview',
  listings: 'Listings',
  sales: 'Sales and payouts',
} as const;

/** Every read the hub summarizes, each only where the person may make it. */
function usePublisherRecords(
  { organizationId, access }: HubProps,
  enabled: boolean,
) {
  const listings = useManagedListings(
    organizationId,
    enabled && access.listings,
  );
  const shares = useRevenueShares(
    organizationId,
    enabled && (access.manage || access.readFinance),
  );
  const purchases = useCurriculumPurchases(
    organizationId,
    enabled && access.readFinance,
  );
  const payables = useSupplierPayables(
    organizationId,
    enabled && access.readFinance,
  );
  const online = useOnlineSales(organizationId, enabled && access.onlineSales, [
    'sales',
    'disputes',
    'account',
    'supplierPayouts',
  ]);
  const materials = useOrganizationMaterials(
    organizationId,
    enabled && access.open,
  );
  const tutoring = useOrganizationTutoring(
    organizationId,
    enabled && access.open,
  );
  const queries = [
    listings,
    shares,
    purchases,
    payables,
    materials,
    tutoring,
    online.sales,
    online.disputes,
    online.account,
    online.supplierPayouts,
  ];
  const records: PublisherRecords = {
    organizationId,
    listings: listings.data?.items ?? [],
    shares: shares.data?.items ?? [],
    purchases: purchases.data?.items ?? [],
    payables: payables.data?.items ?? [],
    disputes: online.disputes.data?.items ?? [],
    onlineSales: online.sales.data?.items ?? [],
    supplierPayouts: online.supplierPayouts.data?.items.length ?? 0,
    payoutAccount: Boolean(online.account.data?.account),
    materials:
      materials.data?.items.filter((item) => !item.withdrawnAt).length ?? 0,
    tutoring:
      tutoring.data?.items.filter((item) => !item.withdrawnAt).length ?? 0,
  };
  const failed = queries.filter(
    (query) => query.error != null && query.data === undefined,
  );
  return {
    records,
    loading: queries.some((query) => query.loading && query.data === undefined),
    error: failed[0]?.error,
    partial:
      [listings, shares, purchases, payables, materials, tutoring].some(
        (query) => query.data?.complete === false,
      ) ||
      [online.sales, online.disputes, online.supplierPayouts].some(
        (query) => query.data?.complete === false,
      ),
    retry: () => failed.forEach((query) => void query.refetch()),
  };
}

/** Managing what the organization sells, apart from browsing what it can buy. */
export function PublisherHub(props: HubProps) {
  const { access } = props;
  const [view, setView] = useUrlChoice('view', publisherViews, 'overview');
  const available = publisherViews.filter(
    (item) => item !== 'sales' || access.readFinance,
  );
  const selected = available.includes(view) ? view : 'overview';
  const hub = usePublisherRecords(props, selected === 'overview');
  // A failed read cannot prove the organization sells nothing.
  const invited =
    selected === 'overview' &&
    !hub.loading &&
    hub.error === undefined &&
    !sellsAnything(hub.records);
  if (invited)
    return <Invitation {...props} onStart={() => setView('listings')} />;
  const contents = {
    overview: <Overview hub={hub} {...props} />,
    listings: <Listings {...props} />,
    sales: <Sales {...props} />,
  };
  return (
    <ContentTabs
      label="Publisher hub"
      selected={selected}
      onChange={(id) => {
        const next = available.find((item) => item === id);
        if (next) setView(next);
      }}
      tabs={available.map((id) => ({
        id,
        label: viewLabels[id],
        content: id === selected ? contents[id] : null,
      }))}
    />
  );
}

function Invitation({
  organizationId,
  access,
  onStart,
}: HubProps & { onStart: () => void }) {
  return (
    <EmptyState
      kind="first-use"
      title="Start selling"
      description={
        access.writeFinance
          ? 'Sell a file or tutoring to your families, offer a published course to other organizations, or set up payouts to sell program places online. Your listings, orders and payouts then appear here.'
          : 'Your organization does not sell anything yet. Someone with finance permission can start, because a listing sets a price.'
      }
      actions={
        <>
          {access.propose ? (
            <Button type="button" onClick={onStart}>
              Start with a listing
            </Button>
          ) : null}
          {access.writeFinance ? (
            <PayoutSetupButton
              organizationId={organizationId}
              started={false}
            />
          ) : null}
        </>
      }
    />
  );
}

function Overview({
  hub,
  organizationId,
  access,
}: HubProps & { hub: ReturnType<typeof usePublisherRecords> }) {
  const names = useOrganizationNames(organizationId);
  const totals = publisherTotals(hub.records);
  const tasks = publisherTasks(hub.records);
  const waiting = waitingListings(hub.records.listings);
  const money = (amounts: typeof totals.programSales) =>
    amounts.length
      ? amounts
          .map(({ amount, currency }) =>
            Number(amount) === 0
              ? `${currency} 0.00`
              : formatPrice(amount, currency),
          )
          .join(' · ')
      : 'None yet';
  return (
    <QueryState
      loading={hub.loading ? 'Loading your publishing.' : undefined}
      error={
        hub.error === undefined
          ? undefined
          : requestErrorMessage(
              hub.error,
              'Some of your publishing could not be loaded.',
            )
      }
      onRetry={hub.retry}
    >
      <Stack>
        {tasks.length ? (
          <Notice tone="attention">
            <strong>Needs attention:</strong>{' '}
            {tasks.map((task, index) => (
              <span key={task.id}>
                {index ? ', ' : ''}
                <TextLink asChild>
                  <Link to={publisherHubPath(task.view)}>{task.text}</Link>
                </TextLink>
              </span>
            ))}
            .
          </Notice>
        ) : null}
        {hub.partial ? (
          <Notice tone="info">
            These figures cover the records loaded; more exist.
          </Notice>
        ) : null}
        <Panel title="Selling now">
          <RecordFacts
            items={[
              ...(access.listings
                ? [
                    {
                      label: 'Active listings',
                      value: String(totals.activeListings),
                    },
                    {
                      label: 'Materials on sale',
                      value: String(hub.records.materials),
                    },
                    {
                      label: 'Tutoring on sale',
                      value: String(hub.records.tutoring),
                    },
                  ]
                : []),
              ...(access.readFinance
                ? [
                    {
                      label: 'Licenses sold',
                      value: String(totals.licensesSold),
                    },
                    {
                      label: 'Curriculum sales',
                      value: money(totals.curriculumSales),
                    },
                  ]
                : []),
              ...(access.onlineSales
                ? [
                    {
                      label: 'Online sales',
                      value: money(totals.programSales),
                    },
                  ]
                : []),
            ]}
          />
        </Panel>
        {access.listings ? (
          <Panel
            title="Listings waiting on someone"
            description="A proposed listing reaches buyers once its distributor accepts it."
          >
            <RecordList
              label="Listings waiting on someone"
              presentation="plain"
              empty="No listings are waiting."
            >
              {waiting.length
                ? waiting.map((listing) => {
                    const stage = listingStage(listing, organizationId);
                    const partner =
                      stage.role === 'supplier'
                        ? listing.distributorId
                        : listing.supplierId;
                    return (
                      <RecordRow
                        key={listing.listingId}
                        title={listing.title}
                        href={marketplaceListingPath(listing.listingId)}
                        detail={organizationLabel(partner, names)}
                        status={
                          <StatusBadge tone={stage.tone}>
                            {stage.label}
                          </StatusBadge>
                        }
                      />
                    );
                  })
                : null}
            </RecordList>
          </Panel>
        ) : null}
      </Stack>
    </QueryState>
  );
}

function Listings({ organizationId, access }: HubProps) {
  const names = useOrganizationNames(organizationId);
  const partners = useDistributionPartners(organizationId, access.propose);
  const shares = useRevenueShares(
    organizationId,
    access.manage || access.readFinance,
  );
  const [proposing, setProposing] = useState(false);
  const [offering, setOffering] = useState(false);
  const partnerList = partners.data ?? [];
  return (
    <Stack>
      {access.manage && !access.propose ? (
        <Notice tone="info">
          Proposing a listing sets its price, so it also needs finance
          permission.
        </Notice>
      ) : null}
      {access.open ? (
        <>
          <OrganizationTutoring
            organizationId={organizationId}
            canSell={access.sellMaterials}
          />
          <OrganizationMaterials
            organizationId={organizationId}
            canSell={access.sellMaterials}
          />
        </>
      ) : null}
      {access.listings ? (
        <CurriculumListingsPanel
          organizationId={organizationId}
          names={names}
          canManage={access.manage}
          {...(access.propose
            ? {
                actions: (
                  <>
                    <Button type="button" onClick={() => setOffering(true)}>
                      Offer a course for free
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setProposing(true)}
                    >
                      Propose a listing
                    </Button>
                  </>
                ),
              }
            : {})}
        />
      ) : null}
      {access.manage || access.readFinance ? (
        <CurriculumRevenueSharesPanel
          organizationId={organizationId}
          names={names}
          partners={partnerList}
          canDecide={access.writeFinance}
        />
      ) : null}
      <CurriculumFreeOfferDrawer
        organizationId={organizationId}
        open={offering}
        onClose={() => setOffering(false)}
      />
      <Drawer
        title="Propose a listing"
        description="Offer published curriculum through a partner organization. The distributor accepts it before buyers can request it."
        open={proposing}
        onClose={() => setProposing(false)}
      >
        {partners.data && partnerList.length === 0 ? (
          <EmptyState
            kind="first-use"
            presentation="region"
            title="No partner organizations yet"
            description="A listing needs a distributor your organization has an accepted relationship with."
            actions={
              <Button asChild variant="secondary">
                <Link to={organizationSectionPath(organizationId, 'partners')}>
                  Add a partner
                </Link>
              </Button>
            }
          />
        ) : (
          <CurriculumListingProposal
            organizationId={organizationId}
            partners={partnerList}
            names={names}
            shares={shares.data?.items ?? []}
          />
        )}
      </Drawer>
    </Stack>
  );
}

function Sales({ organizationId, access }: HubProps) {
  const names = useOrganizationNames(organizationId);
  return (
    <Stack>
      {access.onlineSales ? (
        <OnlineSalesPanel
          organizationId={organizationId}
          canAct={access.writeFinance}
        />
      ) : null}
      <CurriculumPurchasesPanel
        organizationId={organizationId}
        side="seller"
        canReadPayments={access.readFinance}
        canAct={access.writeFinance}
      />
      <CurriculumSupplierPayablesPanel
        organizationId={organizationId}
        names={names}
        canReview={access.writeFinance}
      />
      {access.onlineSales ? (
        <>
          <DisputesPanel organizationId={organizationId} />
          <PayoutsPanel
            organizationId={organizationId}
            canAct={access.writeFinance}
          />
        </>
      ) : null}
    </Stack>
  );
}
