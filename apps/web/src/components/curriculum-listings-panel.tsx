import {
  ActionDialog,
  DirectoryTable,
  EmptyState,
  Notice,
  Panel,
  StatusBadge,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import {
  listingStage,
  type ManagedListing,
} from '../lib/curriculum-distribution.js';
import { organizationLabel } from '../lib/curriculum-distribution-input.js';
import { useManagedListings } from '../lib/curriculum-distribution-queries.js';
import { formatDateTime } from '../lib/format.js';
import { formatPrice } from '../lib/learner-purchase.js';
import { queryView } from '../lib/page-state.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';

type Pending = { kind: 'accept' | 'withdraw'; listing: ManagedListing };

const dialog = {
  accept: {
    title: 'Accept listing',
    description:
      'Offer this curriculum in your organization’s marketplace at the supplier’s wholesale price and revenue share. Buyers can then request it from you.',
    confirm: 'Accept listing',
    accepted: 'Listing accepted. The curriculum is now offered to buyers.',
  },
  withdraw: {
    title: 'Withdraw listing',
    description:
      'Remove this listing from the marketplace. Submitted orders can still be fulfilled, and existing licenses are unaffected.',
    confirm: 'Withdraw listing',
    accepted: 'Listing withdrawn.',
  },
} as const;

/** Curriculum this organization supplies to distributors or distributes for
 * suppliers. The distributor accepts a proposed listing; either side may
 * withdraw an accepted one. */
export function CurriculumListingsPanel({
  organizationId,
  names,
  canManage,
}: {
  organizationId: string;
  names: ReadonlyMap<string, string>;
  canManage: boolean;
}) {
  const { client } = useScopedSdk();
  const listings = useManagedListings(organizationId);
  const transition = useSdkMutation<unknown>();
  const [pending, setPending] = useState<Pending | null>(null);
  const [last, setLast] = useState<Pending['kind']>('accept');
  const headers = { 'x-becomuna-organization': organizationId };

  function confirm() {
    if (!pending) return;
    const { kind, listing } = pending;
    const path = { organizationId, agreementId: listing.listingId };
    setLast(kind);
    void transition.execute(
      async () =>
        kind === 'accept'
          ? unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/curriculum-listings/{agreementId}/acceptance',
                { headers, params: { path } },
              ),
            )
          : unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/curriculum-listings/{agreementId}/withdrawal',
                { headers, params: { path } },
              ),
            ),
      {
        intent: `${kind}:${listing.listingId}`,
        refresh: [listings.refetch],
        onAccepted: () => setPending(null),
      },
    );
  }

  const columns: DirectoryColumn<ManagedListing>[] = [
    {
      id: 'curriculum',
      title: 'Curriculum',
      render: (row) => `${row.title} · version ${row.revision}`,
    },
    {
      id: 'partner',
      title: 'Partner',
      render: (row) => {
        const supplier = row.supplierId === organizationId;
        const partner = supplier ? row.distributorId : row.supplierId;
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
  const copy = pending ? dialog[pending.kind] : dialog.accept;
  return (
    <Panel
      title="Curriculum listings"
      description="Curriculum your organization supplies to distributors, or distributes for its suppliers. A listing reaches buyers once the distributor accepts it."
    >
      <MutationNotice
        error={transition.error}
        refreshError={transition.refreshError}
        accepted={transition.accepted ? dialog[last].accepted : undefined}
      />
      <DirectoryTable
        label="Curriculum listings"
        caption="Listings this organization supplies or distributes"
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
            onClick: (row) => setPending({ kind: 'accept', listing: row }),
          },
          {
            id: 'withdraw',
            label: 'Withdraw listing',
            destructive: true,
            allowed: (row) =>
              canManage && listingStage(row, organizationId).canWithdraw,
            onClick: (row) => setPending({ kind: 'withdraw', listing: row }),
          },
        ]}
      />
      {listings.data && !listings.data.complete ? (
        <Notice tone="attention">Additional listings may exist.</Notice>
      ) : null}
      <ActionDialog
        open={pending !== null}
        title={copy.title}
        description={
          pending
            ? `${pending.listing.title}, version ${pending.listing.revision}. ${copy.description}`
            : copy.description
        }
        confirmLabel={copy.confirm}
        destructive={pending?.kind === 'withdraw'}
        pending={transition.pending}
        onConfirm={confirm}
        onClose={() => {
          if (!transition.pending) setPending(null);
        }}
      />
    </Panel>
  );
}
