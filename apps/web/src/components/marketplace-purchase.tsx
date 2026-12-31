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
  const free = Number(listing.unitAmount) === 0;

  return (
    <Stack>
      {mutation.result ? (
        <Notice tone="success" announcement="polite">
          <strong>
            {free ? 'License requested.' : 'Purchase request recorded.'}
          </strong>{' '}
          {free
            ? 'There is nothing to pay. You can use the course as soon as its owner issues the license.'
            : 'The seller sends an invoice. You can use the course once it is paid and the seller has issued the license.'}
          <RecordFacts
            columns={1}
            items={curriculumPurchaseFacts(mutation.result)}
          />
        </Notice>
      ) : (
        <>
          {confirming ? (
            <Notice tone="attention">
              {free
                ? 'You ask for one license for your organization. It costs nothing.'
                : 'You ask for one license for your organization at the listed price. Nothing is charged now; the seller sends an invoice.'}
            </Notice>
          ) : null}
          {mutation.error != null ? (
            <Notice tone="attention" announcement="assertive">
              Your request was not confirmed. Try again here; it is not sent
              twice.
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
                  ? 'Try again'
                  : confirming
                    ? free
                      ? 'Confirm the request'
                      : 'Confirm purchase request'
                    : free
                      ? 'Get this course for free'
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
