import { learningDestination } from '../lib/learning-destination.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  Notice,
  StatusBadge,
} from '@becomuna/brentwood';
import { Link, useParams } from 'react-router-dom';
import { AdmissionApplicationPanel } from '../components/admission-application-panel.js';
import { PurchasePanel } from '../components/purchase-panel.js';
import { loadDeployment } from '../lib/learner-data.js';
import { useSdkQuery } from '../lib/query.js';

export function DiscoveryDetailPage() {
  const { deploymentId = '' } = useParams();
  const { client, context, scopeKey } = useScopedSdk();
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
            <Notice tone="info">
              Class discovery does not grant participation. Registration,
              consent, capacity, entitlement, and enrollment are checked
              independently by the API.
            </Notice>
            <PurchasePanel
              deploymentId={detail.data.id}
              available={detail.data.state === 'active'}
            />
            {detail.data.creditEligible ? (
              <AdmissionApplicationPanel
                deploymentId={detail.data.id}
                submissionOpen={detail.data.state === 'active'}
              />
            ) : null}
            {detail.data.classes.length === 0 ? (
              <EmptyState
                title="No Classes are available"
                description="A deployed offering can exist before a native Class is placed."
              />
            ) : null}
            <div className="discovery-grid">
              {detail.data.classes.map((item) => (
                <article className="discovery-card" key={item.id}>
                  <div className="card-actions">
                    <StatusBadge>{item.state}</StatusBadge>
                    <StatusBadge>{item.deliveryMode}</StatusBadge>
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
                    <Link
                      to={learningDestination(`/register/${item.id}`, context)}
                    >
                      Check registration
                    </Link>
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
