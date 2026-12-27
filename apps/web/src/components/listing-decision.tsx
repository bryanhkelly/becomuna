import { ActionDialog } from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import type { ManagedListing } from '../lib/curriculum-distribution.js';
import { useManagedListings } from '../lib/curriculum-distribution-queries.js';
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

/** Accepting or withdrawing a listing, confirmed first. Shared by the listings
 * table and the listing's own record. */
export function useListingDecision(organizationId: string) {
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

  const copy = pending ? dialog[pending.kind] : dialog.accept;
  return {
    ask: (kind: Pending['kind'], listing: ManagedListing) =>
      setPending({ kind, listing }),
    view: (
      <>
        <MutationNotice
          error={transition.error}
          refreshError={transition.refreshError}
          accepted={transition.accepted ? dialog[last].accepted : undefined}
        />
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
      </>
    ),
  };
}
