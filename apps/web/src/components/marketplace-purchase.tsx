import { Button, Notice, RecordFacts, Stack } from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { reserveMarketplaceRequest } from '../lib/marketplace-request-recovery.js';
import {
  curriculumPurchaseFacts,
  marketplacePurchaseBody,
  type MarketplaceListing,
  type MarketplaceOrder,
} from '../lib/curriculum-marketplace-purchase.js';

/** Requests one license of a listing. The same request is recovered on retry. */
export function MarketplacePurchase({
  organizationId,
  listing,
}: {
  organizationId: string;
  listing: MarketplaceListing;
}) {
  const { client, context, organizationHeaders, session } = useScopedSdk();
  const mutation = useSdkMutation<MarketplaceOrder>();
  const [confirming, setConfirming] = useState(false);

  return (
    <Stack>
      {mutation.result ? (
        <Notice tone="success" announcement="polite">
          <strong>Purchase request recorded.</strong> Payment and fulfillment
          are separate; this receipt does not establish access.
          <RecordFacts
            columns={1}
            items={curriculumPurchaseFacts(mutation.result)}
          />
        </Notice>
      ) : (
        <>
          {confirming ? (
            <Notice tone="attention">
              Request one organization-owned curriculum license at the listed
              price. No payment is collected by this action. An existing request
              for this listing on this browser will be recovered.
            </Notice>
          ) : null}
          {mutation.error != null ? (
            <Notice tone="attention" announcement="assertive">
              Purchase was not confirmed. Retry here using the same request
              rather than starting a new purchase.
              {mutation.error instanceof Error
                ? ' ' + mutation.error.message
                : ''}
            </Notice>
          ) : null}
          <div className="action-row">
            <Button
              type="button"
              disabled={mutation.pending}
              loading={mutation.pending}
              onClick={() => {
                if (!confirming) {
                  setConfirming(true);
                  return;
                }
                void mutation.execute(
                  async () => {
                    if (!session) throw new Error('Sign in before purchasing.');
                    const key = await reserveMarketplaceRequest({
                      apiBaseUrl: context.baseUrl,
                      actorId: session.actor.personId,
                      organizationId,
                      listingId: listing.listingId,
                      priceId: listing.priceId,
                    });
                    return unwrap(
                      await client.POST(
                        '/api/v1/organizations/{organizationId}/curriculum-purchases',
                        {
                          headers: organizationHeaders,
                          params: { path: { organizationId } },
                          body: marketplacePurchaseBody(listing, key),
                        },
                      ),
                    );
                  },
                  { intent: listing.listingId + ':' + listing.priceId },
                );
              }}
            >
              {mutation.pending
                ? 'Submitting...'
                : mutation.error != null
                  ? 'Retry purchase request'
                  : confirming
                    ? 'Confirm purchase request'
                    : 'Request purchase'}
            </Button>
            {confirming && mutation.error == null ? (
              <Button
                type="button"
                variant="outline"
                disabled={mutation.pending}
                onClick={() => setConfirming(false)}
              >
                Cancel
              </Button>
            ) : null}
          </div>
        </>
      )}
    </Stack>
  );
}
