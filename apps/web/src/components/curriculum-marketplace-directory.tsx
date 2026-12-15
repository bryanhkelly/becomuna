import {
  Button,
  EmptyState,
  Notice,
  Panel,
  QueryState,
  Stack,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useState, type ReactNode } from 'react';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useSdkQuery, type QueryResult } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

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

export function CurriculumMarketplaceDirectory({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client, organizationHeaders, scopeKey } = useScopedSdk();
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
                Version {item.revision} · {item.supplierName}
              </p>
              <p>Distributed by {item.distributorName}</p>
              <p>
                Price: {item.currency} {item.unitAmount}
              </p>
              <p>
                License end:{' '}
                {formatDateTime(item.licenseValidTo, { empty: 'No fixed end' })}
              </p>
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
                Version {item.revision} · {item.supplierName}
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
