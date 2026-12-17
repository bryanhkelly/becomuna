import { createBecomunaClient } from '@becomuna/sdk';
import {
  Button,
  EmptyState,
  PageFrame,
  Panel,
  QueryState,
  StatusBadge,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { WebsiteContent } from '../components/website-content.js';
import { unwrap } from '../lib/api.js';
import { webConfiguration } from '../lib/config.js';
import { useSdkQuery } from '../lib/query.js';
import { formatDate } from '../lib/format.js';
import { formatPrice } from '../lib/learner-purchase.js';
import {
  normalizePublicHostname,
  publicOfferingDestination,
} from '../lib/public-website.js';

export function PublicWebsitePage() {
  const { hostname = '' } = useParams();
  const normalized = normalizePublicHostname(hostname);
  if (!normalized) {
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <EmptyState title="Website unavailable" kind="records" />
      </PageFrame>
    );
  }
  return <PublicWebsite key={normalized} hostname={normalized} />;
}

function PublicWebsite({ hostname }: { hostname: string }) {
  const client = useMemo(
    () => createBecomunaClient(webConfiguration.apiBaseUrl),
    [],
  );
  const website = useSdkQuery(`public-website:${hostname}`, async (signal) =>
    unwrap(
      await client.GET('/api/v1/public/websites/{hostname}', {
        params: { path: { hostname } },
        signal,
        cache: 'no-store',
      }),
    ),
  );
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <QueryState
        loading={website.loading ? 'Loading published website.' : undefined}
        error={
          website.error ? 'This published website is unavailable.' : undefined
        }
        onRetry={() => void website.refetch()}
        isEmpty={!website.loading && !website.data}
        empty={<EmptyState title="Website unavailable" kind="records" />}
      >
        {!website.loading && !website.error && website.data ? (
          <>
            <WebsiteContent {...website.data} />
            <PublicOfferings client={client} hostname={hostname} />
          </>
        ) : null}
      </QueryState>
    </PageFrame>
  );
}

/** Offerings the website's organization has opened to the public. Buying or
 * registering happens in Becomuna after sign-in; Becomuna is the merchant of
 * record. Rendered outside the sandboxed partner document so actions work
 * without loosening its sandbox. */
function PublicOfferings({
  client,
  hostname,
}: {
  client: ReturnType<typeof createBecomunaClient>;
  hostname: string;
}) {
  const offerings = useSdkQuery(
    `public-website-offerings:${hostname}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/public/websites/{hostname}/offerings', {
          params: { path: { hostname } },
          signal,
          cache: 'no-store',
        }),
      ),
  );
  const items = offerings.data?.items ?? [];
  if (!offerings.loading && !offerings.error && items.length === 0) return null;
  return (
    <Panel
      title="Programs open for registration"
      description="Sign in to Becomuna to buy or register. Becomuna processes payment and issues your receipt."
    >
      <QueryState
        loading={offerings.loading ? 'Loading programs.' : undefined}
        error={offerings.error ? 'Programs are unavailable.' : undefined}
        onRetry={() => void offerings.refetch()}
      >
        <ul className="workspace-list">
          {items.map((offering) => {
            const destination = publicOfferingDestination(offering);
            const price = offering.prices[0];
            return (
              <li key={offering.deploymentId}>
                <strong>{offering.title}</strong>
                {offering.creditEligible ? (
                  <StatusBadge tone="info">Credit eligible</StatusBadge>
                ) : null}
                {offering.description ? <p>{offering.description}</p> : null}
                <small>
                  {[
                    offering.startsAt
                      ? `Starts ${formatDate(offering.startsAt)}`
                      : null,
                    offering.registrationClosesAt
                      ? `Registration closes ${formatDate(offering.registrationClosesAt)}`
                      : null,
                    price
                      ? offering.prices.length > 1
                        ? `From ${formatPrice(price.amount, price.currency)}`
                        : formatPrice(price.amount, price.currency)
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
                {destination ? (
                  <Button asChild size="sm">
                    <Link to={destination}>
                      {offering.action.kind === 'purchase' ? 'Buy' : 'Register'}
                    </Link>
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      </QueryState>
    </Panel>
  );
}
