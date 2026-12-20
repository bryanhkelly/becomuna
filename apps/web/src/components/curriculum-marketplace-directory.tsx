import {
  Button,
  EmptyState,
  Notice,
  Panel,
  QueryState,
  RecordFacts,
  Stack,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { formatDateTime } from '../lib/format.js';
import { useSdkQuery, type QueryResult } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { reserveMarketplaceRequest } from '../lib/marketplace-request-recovery.js';
import {
  curriculumPurchaseFacts,
  marketplacePurchaseBody,
  type MarketplaceListing,
  type MarketplaceOrder,
} from '../lib/curriculum-marketplace-purchase.js';

type MarketplacePage =
  paths['/api/v1/organizations/{organizationId}/curriculum-marketplace']['get']['responses'][200]['content']['application/json'];
type LibraryPage =
  paths['/api/v1/organizations/{organizationId}/acquired-curriculum']['get']['responses'][200]['content']['application/json'];

function Directory<T extends { items: unknown[]; nextCursor: string | null }>({
  title,
  emptyTitle,
  query,
  cursor,
  setCursor,
  children,
}: {
  title: string;
  emptyTitle: string;
  query: QueryResult<T>;
  cursor: string | undefined;
  setCursor: (cursor: string | undefined) => void;
  children: ReactNode;
}) {
  return (
    <Panel title={title}>
      <QueryState
        loading={query.loading ? 'Loading curriculum records.' : undefined}
        error={query.error instanceof Error ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        isEmpty={!query.loading && query.data?.items.length === 0}
        empty={<EmptyState title={emptyTitle} kind="records" />}
      >
        {query.data && !query.error ? children : null}
        <div className="action-row">
          <Button
            type="button"
            variant="outline"
            disabled={!cursor || query.loading}
            onClick={() => setCursor(undefined)}
          >
            First page
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!query.data?.nextCursor || query.loading}
            onClick={() => setCursor(query.data?.nextCursor || undefined)}
          >
            Next page
          </Button>
        </div>
      </QueryState>
    </Panel>
  );
}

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

export function CurriculumMarketplaceDirectory({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client, organizationHeaders, scopeKey, session } = useScopedSdk();
  const canPurchase =
    session?.workspace.organizationId === organizationId &&
    session.workspace.capabilities.includes('write_finance');
  const [marketCursor, setMarketCursor] = useState<string>();
  const [libraryCursor, setLibraryCursor] = useState<string>();
  // This panel is mounted only on the explicit organization purchasing page.
  // The server still requires organization-wide authority for every read.
  const market = useSdkQuery<MarketplacePage>(
    `${scopeKey}:curriculum-marketplace:${organizationId}:${marketCursor || 'first'}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/curriculum-marketplace',
          {
            headers: organizationHeaders,
            signal,
            params: {
              path: { organizationId },
              query: {
                limit: 50,
                ...(marketCursor ? { cursor: marketCursor } : {}),
              },
            },
          },
        ),
      ),
  );
  const library = useSdkQuery<LibraryPage>(
    `${scopeKey}:acquired-curriculum:${organizationId}:${libraryCursor || 'first'}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/acquired-curriculum',
          {
            headers: organizationHeaders,
            signal,
            params: {
              path: { organizationId },
              query: {
                limit: 50,
                ...(libraryCursor ? { cursor: libraryCursor } : {}),
              },
            },
          },
        ),
      ),
  );

  return (
    <Stack>
      <Notice tone="info">
        Curriculum listings and acquired licenses are organization-wide records.
        Availability and license effectiveness come from the server. A listing
        is not an order or evidence of payment.
      </Notice>
      <Directory
        title="Curriculum marketplace"
        emptyTitle="No available curriculum listings"
        query={market}
        cursor={marketCursor}
        setCursor={setMarketCursor}
      >
        <ul className="workspace-list">
          {market.data?.items.map((item) => (
            <li key={item.listingId}>
              <strong>{item.title}</strong>
              <p>
                Version {item.revision} ·{' '}
                <Link to={organizationRecordLink(item.supplierId).href}>
                  {item.supplierName}
                </Link>
              </p>
              <p>
                Distributed by{' '}
                <Link to={organizationRecordLink(item.distributorId).href}>
                  {item.distributorName}
                </Link>
              </p>
              <p>
                Price: {item.currency} {item.unitAmount}
              </p>
              <p>
                License end:{' '}
                {formatDateTime(item.licenseValidTo, { empty: 'No fixed end' })}
              </p>
              {canPurchase ? (
                <MarketplacePurchase
                  key={item.listingId + ':' + item.priceId}
                  organizationId={organizationId}
                  listing={item}
                />
              ) : null}
            </li>
          ))}
        </ul>
      </Directory>
      <Directory
        title="Acquired curriculum"
        emptyTitle="No acquired curriculum licenses"
        query={library}
        cursor={libraryCursor}
        setCursor={setLibraryCursor}
      >
        <ul className="workspace-list">
          {library.data?.items.map((item) => (
            <li key={item.licenseId}>
              <strong>{item.title}</strong>
              <p>
                Version {item.revision} ·{' '}
                <Link to={organizationRecordLink(item.supplierId).href}>
                  {item.supplierName}
                </Link>
              </p>
              <p>
                {item.licenseEffective
                  ? 'License effective'
                  : 'License not currently effective'}
                {' · '}
                {item.licenseStatus} · {item.fulfillmentState}
              </p>
              <p>
                Valid from:{' '}
                {formatDateTime(item.validFrom, { empty: 'Not specified' })}
                {' · '}Valid to:{' '}
                {formatDateTime(item.validTo, { empty: 'No fixed end' })}
              </p>
            </li>
          ))}
        </ul>
      </Directory>
    </Stack>
  );
}
