import { createBecomunaClient } from '@becomuna/sdk';
import { EmptyState, PageFrame, QueryState } from '@becomuna/brentwood';
import { useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { WebsiteContent } from '../components/website-content.js';
import { unwrap } from '../lib/api.js';
import { webConfiguration } from '../lib/config.js';
import { useSdkQuery } from '../lib/query.js';
import { normalizePublicHostname } from '../lib/public-website.js';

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
          <WebsiteContent {...website.data} />
        ) : null}
      </QueryState>
    </PageFrame>
  );
}
