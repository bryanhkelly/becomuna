import {
  ActionDialog,
  Button,
  DirectoryTable,
  Drawer,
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
  revenueShareStage,
  type RevenueShare,
  type ShareDecision,
} from '../lib/curriculum-distribution.js';
import {
  formatShare,
  organizationLabel,
} from '../lib/curriculum-distribution-input.js';
import { useRevenueShares } from '../lib/curriculum-distribution-queries.js';
import { formatDateTime } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';
import { CurriculumRevenueShareProposal } from './curriculum-revenue-share-proposal.js';

const decisionCopy: Record<
  ShareDecision,
  { action: string; description: string; accepted: string }
> = {
  accepted: {
    action: 'Accept revenue share',
    description:
      'The supplier receives this share of each paid sale of its curriculum, after refunds. Listings that name this share can then be accepted.',
    accepted: 'Revenue share accepted.',
  },
  rejected: {
    action: 'Decline revenue share',
    description:
      'The supplier can propose a new revision with different terms.',
    accepted: 'Revenue share declined.',
  },
  withdrawn: {
    action: 'Withdraw proposal',
    description: 'The distributor can no longer accept this revision.',
    accepted: 'Proposal withdrawn.',
  },
};

/** Supplier compensation terms between a supplier and a distributor. The
 * supplier proposes; the distributor's finance team decides. */
export function CurriculumRevenueSharesPanel({
  organizationId,
  names,
  partners,
  canDecide,
}: {
  organizationId: string;
  names: ReadonlyMap<string, string>;
  partners: readonly { relationshipId: string; organizationId: string }[];
  canDecide: boolean;
}) {
  const { client } = useScopedSdk();
  const shares = useRevenueShares(organizationId);
  const decision = useSdkMutation<unknown>();
  const [proposing, setProposing] = useState(false);
  const [pending, setPending] = useState<{
    share: RevenueShare;
    decision: ShareDecision;
  } | null>(null);
  const [last, setLast] = useState<ShareDecision>('accepted');
  const headers = { 'x-becomuna-organization': organizationId };

  const decide = () => {
    if (!pending) return;
    setLast(pending.decision);
    void decision.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/curriculum-revenue-shares/{agreementId}/decision',
            {
              headers,
              params: {
                path: {
                  organizationId,
                  agreementId: pending.share.agreementId,
                },
              },
              body: { decision: pending.decision },
            },
          ),
        ),
      {
        intent: `${pending.decision}:${pending.share.agreementId}`,
        refresh: [shares.refetch],
        onAccepted: () => setPending(null),
      },
    );
  };

  const columns: DirectoryColumn<RevenueShare>[] = [
    {
      id: 'partner',
      title: 'Partner',
      render: (row) => {
        const supplier = row.supplierId === organizationId;
        const partner = supplier ? row.distributorId : row.supplierId;
        return (
          <>
            {supplier ? 'Distributor ' : 'Supplier '}
            <Link to={organizationRecordLink(partner).href}>
              {organizationLabel(partner, names)}
            </Link>
          </>
        );
      },
    },
    {
      id: 'share',
      title: 'Supplier share',
      align: 'end',
      render: (row) => formatShare(row.supplierShareBps),
    },
    {
      id: 'revision',
      title: 'Revision',
      render: (row) => String(row.revision),
    },
    {
      id: 'term',
      title: 'Term',
      render: (row) =>
        `${formatDateTime(row.validFrom)} to ${formatDateTime(row.validTo, { empty: 'no end' })}`,
    },
    {
      id: 'status',
      title: 'Status',
      render: (row) => {
        const stage = revenueShareStage(row, organizationId);
        return <StatusBadge tone={stage.tone}>{stage.label}</StatusBadge>;
      },
    },
  ];
  const allowed = (row: RevenueShare, value: ShareDecision) =>
    canDecide &&
    revenueShareStage(row, organizationId).decisions.includes(value);
  const copy = decisionCopy[pending?.decision ?? 'accepted'];
  return (
    <Panel
      title="Supplier revenue shares"
      description="The share of each paid curriculum sale the distributor owes its supplier. Paid listings need an accepted share."
      {...(canDecide
        ? {
            actions: (
              <Button
                type="button"
                variant="outline"
                onClick={() => setProposing(true)}
              >
                Propose a revenue share
              </Button>
            ),
          }
        : {})}
    >
      <MutationNotice
        error={decision.error}
        refreshError={decision.refreshError}
        accepted={decision.accepted ? decisionCopy[last].accepted : undefined}
      />
      <DirectoryTable
        label="Supplier revenue shares"
        caption="Proposed and decided revenue-share revisions"
        rows={shares.data?.items ?? []}
        rowKey={(row) => row.agreementId}
        rowLabel={(row) =>
          `${formatShare(row.supplierShareBps)} revision ${row.revision}`
        }
        columns={columns}
        state={queryView(shares, 'Loading revenue shares.')}
        onRetry={() => void shares.refetch()}
        empty={<EmptyState title="No revenue shares" kind="records" />}
        rowActionsPresentation="menu"
        rowActions={(['accepted', 'rejected', 'withdrawn'] as const).map(
          (value) => ({
            id: value,
            label: decisionCopy[value].action,
            destructive: value !== 'accepted',
            allowed: (row: RevenueShare) => allowed(row, value),
            onClick: (row: RevenueShare) =>
              setPending({ share: row, decision: value }),
          }),
        )}
      />
      {shares.data && !shares.data.complete ? (
        <Notice tone="attention">Additional revenue shares may exist.</Notice>
      ) : null}
      <Drawer
        title="Propose a revenue share"
        description="The distributor accepts or rejects it. New terms are a new proposal."
        open={proposing}
        onClose={() => setProposing(false)}
      >
        <CurriculumRevenueShareProposal
          organizationId={organizationId}
          names={names}
          partners={partners}
          onProposed={shares.refetch}
        />
      </Drawer>
      <ActionDialog
        open={pending !== null}
        title={copy.action}
        description={
          pending
            ? `${formatShare(pending.share.supplierShareBps)}, revision ${pending.share.revision}. ${copy.description}`
            : copy.description
        }
        confirmLabel={copy.action}
        destructive={pending?.decision !== 'accepted'}
        pending={decision.pending}
        onConfirm={decide}
        onClose={() => {
          if (!decision.pending) setPending(null);
        }}
      />
    </Panel>
  );
}
