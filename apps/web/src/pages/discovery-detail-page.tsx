import {
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  WorkspaceNotice,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { createApi } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { loadDeployment } from '../lib/learner-data.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

export function DiscoveryDetailPage() {
  const { deploymentId = '' } = useParams();
  const { context } = useApiContext();
  const { scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const detail = useSdkQuery(
    `${scopeKey}:discovery:${deploymentId}`,
    (signal) => loadDeployment({ api: context, client }, deploymentId, signal),
  );

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Learning opportunity"
        title={detail.data?.name || 'Deployment'}
        subtitle="Class availability, capacity, and registration are read from the authoritative deployment and Class records."
        actions={
          <Button asChild variant="secondary">
            <Link to="/discover">Back to discovery</Link>
          </Button>
        }
      />
      <QueryState
        loading={
          detail.loading ? 'Loading this learning opportunity.' : undefined
        }
        error={detail.error instanceof Error ? detail.error.message : undefined}
        onRetry={() => void detail.refetch()}
        isEmpty={!detail.loading && detail.data?.classes.length === 0}
        empty={
          <EmptyState
            title="No Classes are available"
            description="A deployed offering can exist before a native Class is placed."
          />
        }
      >
        {detail.data ? (
          <>
            <RecordFacts
              columns={3}
              items={[
                { label: 'State', value: detail.data.state },
                {
                  label: 'Authorization',
                  value: detail.data.authorizationState || 'Not required',
                },
                {
                  label: 'Participation',
                  value: detail.data.creditEligible
                    ? 'Credit eligible'
                    : 'Noncredit',
                },
              ]}
            />
            <WorkspaceNotice tone="info">
              Class discovery does not grant participation. Registration,
              consent, capacity, entitlement, and enrollment are checked
              independently by the API.
            </WorkspaceNotice>
            <div className="discovery-grid">
              {detail.data.classes.map((item) => (
                <article className="discovery-card" key={item.id}>
                  <div className="card-actions">
                    <span className="status-pill">{item.state}</span>
                    <span className="status-pill">{item.deliveryMode}</span>
                  </div>
                  <h2>{item.title}</h2>
                  <p>
                    {item.sessionCount} scheduled session
                    {item.sessionCount === 1 ? '' : 's'}
                  </p>
                  <p>
                    {item.capacity === null
                      ? 'Capacity not limited'
                      : `${item.capacity} seats configured`}
                  </p>
                  <Button asChild>
                    <Link to={`/register/${item.id}`}>Check registration</Link>
                  </Button>
                </article>
              ))}
            </div>
          </>
        ) : null}
      </QueryState>
    </PageFrame>
  );
}
