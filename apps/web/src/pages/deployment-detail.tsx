import { useSession } from '../lib/session.js';
import {
  Button,
  DirectoryTable,
  EmptyState,
  QueryState,
  RecordFacts,
  RecordHeader,
  RecordLayout,
  WorkspacePanel,
  StatusBadge,
} from '@becomuna/brentwood';
import { Link, useParams } from 'react-router-dom';
import { apiHeaders, createApi, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { useSdkQuery } from '../lib/query';

export function DeploymentDetailPage() {
  const { deploymentId = '' } = useParams();
  const { context, configured } = useApiContext();
  const { scopeKey } = useSession();
  const api = createApi(context);
  const query = useSdkQuery(
    `${scopeKey}:deployment:${deploymentId}`,
    async (signal) =>
      unwrap(
        await api.GET('/api/v1/deployments/{deploymentId}', {
          signal,
          params: { path: { deploymentId } },
          headers: apiHeaders(context),
        }),
      ),
  );
  if (!configured)
    return (
      <div className="page-pad">
        <EmptyState
          title="Connect an authorized session"
          description="Deployment records are protected by the current institutional and operation scope."
        />
      </div>
    );
  const record = query.data;
  return (
    <div className="page-pad">
      <QueryState
        loading={query.loading ? 'Loading deployment...' : undefined}
        error={query.error instanceof Error ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
      >
        <RecordLayout
          header={
            <RecordHeader
              eyebrow="Institutional deployment"
              title={record?.name || 'Deployment'}
              subtitle={<code>{deploymentId}</code>}
              status={<StatusBadge>{record?.state || 'Unknown'}</StatusBadge>}
              actions={
                <>
                  <Button asChild variant="outline">
                    <Link to="/deployments">Directory</Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link to={`/deployments/${deploymentId}/credentials`}>
                      Program credentials
                    </Link>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void query.refetch()}
                  >
                    Refresh
                  </Button>
                </>
              }
            />
          }
          main={
            <WorkspacePanel
              title="Native Classes"
              description="Classes projected from this deployment. The offering version does not itself authorize local operation."
            >
              <DirectoryTable
                label="Deployment Classes"
                caption="Native Classes attached to this authorized deployment."
                rows={record?.classes ?? []}
                rowKey={(row) => row.id}
                columns={[
                  {
                    id: 'title',
                    title: 'Class',
                    render: (row) => (
                      <Link to={`/classes/${row.id}`}>
                        <strong>{row.title}</strong>
                      </Link>
                    ),
                  },
                  {
                    id: 'state',
                    title: 'State',
                    render: (row) => <StatusBadge>{row.state}</StatusBadge>,
                  },
                  {
                    id: 'mode',
                    title: 'Delivery mode',
                    render: (row) => row.deliveryMode,
                  },
                  {
                    id: 'capacity',
                    title: 'Capacity',
                    render: (row) => row.capacity ?? 'Unbounded',
                  },
                  {
                    id: 'sessions',
                    title: 'Sessions',
                    render: (row) => row.sessionCount,
                  },
                ]}
                empty={
                  <EmptyState
                    title="No Classes deployed"
                    description="Place a native Class when the deployment, curriculum, schedule, and operation are ready."
                    actions={
                      <Button asChild variant="outline">
                        <Link
                          to={`/classes?deployment=${encodeURIComponent(deploymentId)}`}
                        >
                          Place Class
                        </Link>
                      </Button>
                    }
                  />
                }
              />
            </WorkspacePanel>
          }
          rail={
            <div className="rail-stack">
              <WorkspacePanel title="Deployment facts">
                <RecordFacts
                  columns={1}
                  items={[
                    {
                      label: 'Operation',
                      value: <code>{record?.operationId || '-'}</code>,
                    },
                    {
                      label: 'Program',
                      value: <code>{record?.programId || '-'}</code>,
                    },
                    {
                      label: 'Offering',
                      value: <code>{record?.offeringId || '-'}</code>,
                    },
                    {
                      label: 'Offering version',
                      value: <code>{record?.offeringVersionId || '-'}</code>,
                    },
                    {
                      label: 'Authorization',
                      value: record?.authorizationState || 'Not present',
                    },
                    {
                      label: 'Participation',
                      value: record?.creditEligible
                        ? 'Credit eligible'
                        : 'Noncredit',
                    },
                    { label: 'Timezone', value: record?.timezone || '-' },
                    { label: 'Starts', value: record?.startsAt || '-' },
                    { label: 'Ends', value: record?.endsAt || '-' },
                  ]}
                />
              </WorkspacePanel>
              <WorkspacePanel title="Owned destinations">
                <Link
                  to={`/classes?deployment=${encodeURIComponent(deploymentId)}`}
                >
                  Manage native Classes
                </Link>
                <p>
                  Site qualification and branded publication remain APP-01 and
                  APP-05 workflows.
                </p>
              </WorkspacePanel>
            </div>
          }
        />
      </QueryState>
    </div>
  );
}
