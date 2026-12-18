import { useSession } from '../lib/session.js';
import {
  Button,
  DirectoryTable,
  EmptyState,
  QueryState,
  Panel,
  WorkspaceShell,
  StatusBadge,
} from '@becomuna/brentwood';
import { Link, useSearchParams } from 'react-router-dom';
import { deploymentRecordLink } from '../lib/person-record-links.js';
import { formText, OperationForm } from '../components/operation-form';
import { recordField } from '../components/record-selectors.js';
import { apiHeaders, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { useSdkQuery } from '../lib/query';
import { recordPath } from '../lib/record-routes.js';

export function ClassesPage() {
  const { context, configured, client: api } = useApiContext();
  const { scopeKey } = useSession();
  const [search] = useSearchParams();
  const deploymentFilter = search.get('deployment');
  const query = useSdkQuery(
    `${scopeKey}:classes:${deploymentFilter || ''}`,
    async (signal) => {
      const deploymentIds = deploymentFilter
        ? [deploymentFilter]
        : unwrap(
            await api.GET('/api/v1/deployments', {
              signal,
              params: { query: { limit: 99 } },
              headers: apiHeaders(context),
            }),
          ).items.map((item) => item.id);
      const deployments = await Promise.all(
        deploymentIds.map(async (deploymentId) =>
          unwrap(
            await api.GET('/api/v1/deployments/{deploymentId}', {
              signal,
              params: { path: { deploymentId } },
              headers: apiHeaders(context),
            }),
          ),
        ),
      );
      return {
        deployments,
        classes: deployments.flatMap((deployment) =>
          deployment.classes.map((item) => ({
            ...item,
            deploymentId: deployment.id,
            creditEligible: deployment.creditEligible,
          })),
        ),
      };
    },
  );

  return (
    <WorkspaceShell
      title="Class directory"
      subtitle="Credit and noncredit classes across your programs."
      width="wide"
      actions={
        <Button
          type="button"
          variant="secondary"
          onClick={() => void query.refetch()}
        >
          Refresh
        </Button>
      }
    >
      {!configured ? (
        <EmptyState
          title="Connect an authorized session"
          description="Class projections are loaded from authorized deployment records."
        />
      ) : (
        <QueryState
          loading={query.loading ? 'Loading classes...' : undefined}
          error={query.error instanceof Error ? query.error.message : undefined}
          onRetry={() => void query.refetch()}
        >
          <Panel
            title="Classes"
            description={`${query.data?.classes.length ?? 0} authorized Classes`}
          >
            <DirectoryTable
              label="Class directory"
              caption="Classes in your program deployments."
              rows={query.data?.classes ?? []}
              rowKey={(row) => row.id}
              columns={[
                {
                  id: 'title',
                  title: 'Class',
                  render: (row) => (
                    <div className="page-stack">
                      <Link to={recordPath({ kind: 'class', classId: row.id })}>
                        <strong>{row.title}</strong>
                      </Link>
                      <Link
                        to={`/messages?classId=${encodeURIComponent(row.id)}`}
                      >
                        Messages
                      </Link>
                    </div>
                  ),
                },
                {
                  id: 'state',
                  title: 'State',
                  render: (row) => <StatusBadge>{row.state}</StatusBadge>,
                },
                {
                  id: 'delivery',
                  title: 'Mode',
                  render: (row) => row.deliveryMode,
                },
                {
                  id: 'sessions',
                  title: 'Sessions',
                  render: (row) => row.sessionCount,
                },
                {
                  id: 'capacity',
                  title: 'Capacity',
                  render: (row) => row.capacity ?? 'Unbounded',
                },
                {
                  id: 'policy',
                  title: 'Policy',
                  render: (row) =>
                    row.creditEligible ? 'Credit eligible' : 'Noncredit',
                },
                {
                  id: 'deployment',
                  title: 'Deployment',
                  render: (row) => (
                    <Link to={deploymentRecordLink(row.deploymentId).href}>
                      Open
                    </Link>
                  ),
                },
              ]}
              empty={
                <EmptyState
                  title="No Classes in scope"
                  description="Create a class on a deployment, or switch to another workspace."
                />
              }
            />
          </Panel>

          <Panel
            title="Create class"
            description="One class serves credit and noncredit learners."
          >
            <OperationForm
              fields={[
                recordField(
                  {
                    name: 'deploymentId',
                    label: 'Program offering',
                    required: true,
                    initialValue: deploymentFilter || '',
                  },
                  context.organizationId ?? '',
                  'deployment',
                ),
                { name: 'title', label: 'Class title', required: true },
                {
                  name: 'deliveryMode',
                  label: 'Delivery mode',
                  required: true,
                  type: 'select',
                  initialValue: 'onsite',
                  options: [
                    { value: 'onsite', label: 'On-site' },
                    { value: 'online_live', label: 'Online live' },
                    { value: 'self_paced', label: 'Self-paced' },
                    { value: 'blended', label: 'Blended' },
                    { value: 'facilitated', label: 'Facilitated' },
                  ],
                },
                {
                  name: 'capacity',
                  label: 'Capacity',
                  type: 'number',
                  description: 'Leave at zero for no capacity limit.',
                },
                {
                  name: 'sessionCount',
                  label: 'Session count',
                  required: true,
                  type: 'number',
                  initialValue: 1,
                },
                {
                  name: 'startsAt',
                  label: 'Starts at',
                  type: 'datetime-local',
                },
                { name: 'endsAt', label: 'Ends at', type: 'datetime-local' },
              ]}
              submitLabel="Create class"
              successLabel="Class created."
              onSubmit={async (values) =>
                unwrap(
                  await api.POST('/api/v1/classes', {
                    headers: apiHeaders(context),
                    body: {
                      deploymentId: String(values['deploymentId']),
                      title: String(values['title']),
                      deliveryMode: String(values['deliveryMode']) as
                        | 'onsite'
                        | 'online_live'
                        | 'self_paced'
                        | 'blended'
                        | 'facilitated',
                      capacity:
                        Number(values['capacity']) > 0
                          ? Number(values['capacity'])
                          : null,
                      sessionCount: Number(values['sessionCount']),
                      startsAt: formText(values['startsAt'])
                        ? new Date(formText(values['startsAt'])).toISOString()
                        : null,
                      endsAt: formText(values['endsAt'])
                        ? new Date(formText(values['endsAt'])).toISOString()
                        : null,
                      idempotencyKey: String(values['idempotencyKey']),
                    },
                  }),
                )
              }
              refresh={[query.refetch]}
              nextActions={(result) => [
                {
                  href: recordPath({ kind: 'class', classId: result.classId }),
                  label: 'Open the new class',
                },
                {
                  href: `/enrollments?classId=${encodeURIComponent(result.classId)}`,
                  label: 'Enroll learners',
                },
              ]}
            />
          </Panel>
        </QueryState>
      )}
    </WorkspaceShell>
  );
}
