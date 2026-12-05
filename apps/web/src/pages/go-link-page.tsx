import {
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
} from '@becomuna/brentwood';
import { createBecomunaClient } from '@becomuna/sdk';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { webConfiguration } from '../lib/config.js';
import {
  managedBrowserDestination,
  validManagedCode,
} from '../lib/managed-link.js';
import { useSdkQuery } from '../lib/query.js';

export function GoLinkPage() {
  const { code = '' } = useParams();
  if (!validManagedCode(code)) {
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <EmptyState title="Link unavailable" kind="records" />
      </PageFrame>
    );
  }
  return <ResolvedGoLink key={code} code={code} />;
}

function ResolvedGoLink({ code }: { code: string }) {
  const client = useMemo(
    () => createBecomunaClient(webConfiguration.apiBaseUrl),
    [],
  );
  const result = useSdkQuery(`public-go:${code}`, async (signal) =>
    unwrap(
      await client.GET('/api/v1/go/{code}', {
        params: { path: { code } },
        signal,
        cache: 'no-store',
      }),
    ),
  );
  const destination = result.data
    ? managedBrowserDestination(result.data.destination)
    : null;
  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <PageHeader eyebrow="Becomuna" title="Shared link" />
      <QueryState
        loading={result.loading ? 'Checking link availability.' : undefined}
        error={result.error ? 'This link is unavailable.' : undefined}
        onRetry={() => void result.refetch()}
      >
        {!result.loading && !result.error && result.data ? (
          destination ? (
            <>
              <p>
                Continue to the learning workspace. Sign-in and normal access
                checks still apply.
              </p>
              <Link to={destination}>Continue</Link>
            </>
          ) : (
            <EmptyState
              title="Destination not available in this application"
              kind="records"
            />
          )
        ) : null}
      </QueryState>
    </PageFrame>
  );
}
