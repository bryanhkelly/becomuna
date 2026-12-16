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
import { resolvedLearningPath, validManagedCode } from '../lib/managed-link.js';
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
  const result = useSdkQuery(`public-go-destination:${code}`, async (signal) =>
    unwrap(
      await client.GET('/api/v1/go/{code}/destination', {
        params: { path: { code } },
        signal,
        cache: 'no-store',
      }),
    ),
  );
  const destination = result.data ? resolvedLearningPath(result.data) : null;
  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <PageHeader
        title={
          destination && result.data?.kind === 'class'
            ? 'Class registration'
            : 'Shared link'
        }
      />
      <QueryState
        loading={result.loading ? 'Checking link availability.' : undefined}
        error={result.error ? 'This link is unavailable.' : undefined}
        onRetry={() => void result.refetch()}
      >
        {!result.loading && !result.error && result.data ? (
          destination ? (
            <>
              <p>
                {result.data.kind === 'class'
                  ? 'Sign in to check availability and registration options. Opening this link does not reserve a seat.'
                  : 'Continue to the learning workspace. Sign-in and normal access checks still apply.'}
              </p>
              <Link to={destination}>
                {result.data.kind === 'class'
                  ? 'Check registration'
                  : 'Continue'}
              </Link>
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
