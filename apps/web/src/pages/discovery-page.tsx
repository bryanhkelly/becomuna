import {
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  WorkspaceNotice,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { loadDeployments } from '../lib/learner-data.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

export function DiscoveryPage() {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const discovery = useSdkQuery(
    `${scopeKey}:learner-discovery`,
    async (signal) => {
      const [programs, deployments] = await Promise.all([
        client.GET('/api/v1/programs', {
          headers,
          signal,
          params: { query: { limit: 100 } },
        }),
        loadDeployments({ api: context, client }, signal),
      ]);
      return {
        programs: unwrap(programs).items.filter(
          (item) => item.status === 'published',
        ),
        deployments,
      };
    },
  );

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Learning discovery"
        title="Programs and Classes"
        subtitle="Authorized published programs and deployed Class opportunities. A listing does not equal eligibility or enrollment."
        actions={
          <Button
            type="button"
            variant="secondary"
            onClick={() => void discovery.refetch()}
          >
            Refresh
          </Button>
        }
      />
      <QueryState
        loading={
          discovery.loading
            ? 'Loading authorized learning opportunities.'
            : undefined
        }
        error={
          discovery.error instanceof Error ? discovery.error.message : undefined
        }
        onRetry={() => void discovery.refetch()}
        isEmpty={
          !discovery.loading &&
          !discovery.data?.programs.length &&
          !discovery.data?.deployments.items.length
        }
        empty={
          <EmptyState
            title="No learning opportunities in scope"
            description="Published programs and deployed Classes appear only where the active account has discovery access."
          />
        }
      >
        <section className="page-stack">
          <div>
            <h2>Published programs</h2>
            <div className="discovery-grid">
              {discovery.data?.programs.map((program) => (
                <article className="discovery-card" key={program.id}>
                  <span className="status-pill">{program.status}</span>
                  <h2>{program.title}</h2>
                  <p>
                    Program record <code>{program.id}</code>
                  </p>
                </article>
              ))}
            </div>
          </div>
          <div>
            <h2>Deployed Classes</h2>
            <div className="discovery-grid">
              {discovery.data?.deployments.items.map((deployment) => (
                <article className="discovery-card" key={deployment.id}>
                  <span className="status-pill">{deployment.state}</span>
                  <h2>{deployment.name}</h2>
                  <p>
                    Offering <code>{deployment.offeringVersionId}</code>
                  </p>
                  <Button asChild variant="outline">
                    <Link to={`/discover/${deployment.id}`}>View Classes</Link>
                  </Button>
                </article>
              ))}
            </div>
          </div>
          {!discovery.data?.deployments.complete ? (
            <WorkspaceNotice tone="attention">
              More deployments exist beyond this bounded discovery read.
            </WorkspaceNotice>
          ) : null}
        </section>
      </QueryState>
    </PageFrame>
  );
}
