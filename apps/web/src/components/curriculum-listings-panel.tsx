import {
  DirectoryTable,
  EmptyState,
  Notice,
  Panel,
  StatusBadge,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  listingStage,
  type ManagedListing,
} from '../lib/curriculum-distribution.js';
import { organizationLabel } from '../lib/curriculum-distribution-input.js';
import { marketplaceListingPath } from '../lib/marketplace.js';
import { useManagedListings } from '../lib/curriculum-distribution-queries.js';
import { formatDateTime } from '../lib/format.js';
import { formatPrice } from '../lib/learner-purchase.js';
import { queryView } from '../lib/page-state.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { useListingDecision } from './listing-decision.js';

/** Curriculum this organization supplies to distributors or distributes for
 * suppliers. The distributor accepts a proposed listing; either side may
 * withdraw an accepted one. */
export function CurriculumListingsPanel({
  organizationId,
  names,
  canManage,
  actions,
}: {
  organizationId: string;
  names: ReadonlyMap<string, string>;
  canManage: boolean;
  actions?: ReactNode;
}) {
  const listings = useManagedListings(organizationId);
  const decision = useListingDecision(organizationId);
  const columns: DirectoryColumn<ManagedListing>[] = [
    {
      id: 'curriculum',
      title: 'Curriculum',
      render: (row) => (
        <Link to={marketplaceListingPath(row.listingId)}>
          {row.title} · version {row.revision}
        </Link>
      ),
    },
    {
      id: 'partner',
      title: 'Partner',
      render: (row) => {
        const supplier = row.supplierId === organizationId;
        const partner = supplier ? row.distributorId : row.supplierId;
        if (partner === organizationId) return 'Offered by your organization';
        return (
          <>
            {supplier ? 'Distributed by ' : 'Supplied by '}
            <Link to={organizationRecordLink(partner).href}>
              {organizationLabel(partner, names)}
            </Link>
          </>
        );
      },
    },
    {
      id: 'price',
      title: 'Price',
      align: 'end',
      render: (row) => formatPrice(row.unitAmount, row.currency),
    },
    {
      id: 'status',
      title: 'Status',
      render: (row) => {
        const stage = listingStage(row, organizationId);
        return (
          <>
            <StatusBadge tone={stage.tone}>{stage.label}</StatusBadge>
            {row.withdrawnAt ? ` ${formatDateTime(row.withdrawnAt)}` : null}
          </>
        );
      },
    },
  ];
  return (
    <Panel
      title="Curriculum listings"
      description="Courses your organization offers itself, supplies to a partner that sells them, or sells for a supplier. One that goes through a partner reaches buyers once the partner accepts it. Open one for its terms."
      actions={actions}
    >
      {decision.view}
      <DirectoryTable
        label="Curriculum listings"
        caption="Listings this organization offers, supplies or sells"
        rows={listings.data?.items ?? []}
        rowKey={(row) => row.listingId}
        rowLabel={(row) => row.title}
        columns={columns}
        state={queryView(listings, 'Loading curriculum listings.')}
        onRetry={() => void listings.refetch()}
        empty={
          <EmptyState
            title="No curriculum listings"
            description="Listings a supplier proposes to your organization, or that you propose to a distributor, appear here."
            kind="records"
          />
        }
        rowActionsPresentation="menu"
        rowActions={[
          {
            id: 'accept',
            label: 'Accept listing',
            allowed: (row) =>
              canManage && listingStage(row, organizationId).canAccept,
            onClick: (row) => decision.ask('accept', row),
          },
          {
            id: 'withdraw',
            label: 'Withdraw listing',
            destructive: true,
            allowed: (row) =>
              canManage && listingStage(row, organizationId).canWithdraw,
            onClick: (row) => decision.ask('withdraw', row),
          },
        ]}
      />
      {listings.data && !listings.data.complete ? (
        <Notice tone="attention">Additional listings may exist.</Notice>
      ) : null}
    </Panel>
  );
}
