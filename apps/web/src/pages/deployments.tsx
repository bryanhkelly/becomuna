import {
  Button,
  DirectoryTable,
  EmptyState,
  QueryState,
  WorkspacePanel,
  WorkspaceShell,
} from '@becomuna/brentwood';
import { Link, useSearchParams } from 'react-router-dom';
import { OperationForm } from '../components/operation-form';
import { apiHeaders, createApi, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { useApiQuery } from '../lib/use-api-query';

export function DeploymentsPage() {
  const { context, configured } = useApiContext();
  const [search] = useSearchParams();
  const api = createApi(context);
  const query = useApiQuery(
    `deployments:${context.organizationId}:${context.operationId}`,
    async () => {
      const page = unwrap(
        await api.GET('/api/v1/deployments', {
          params: { query: { limit: 100 } },
          headers: apiHeaders(context),
        }),
      );
      return page;
    },
  );

  return (
    <WorkspaceShell
      eyebrow="APP-02 / Deployment"
      title="Institutional deployments"
      subtitle="Local operating authority is a separate fact from publication, qualification, entitlement, or site discovery."
      width="wide"
      actions={
        <Button type="button" variant="secondary" onClick={query.refresh}>
          Refresh
        </Button>
      }
    >
      {!configured ? (
        <EmptyState
          title="Connect an authorized session"
          description="Deployment records are scoped to the verified actor and institutional context."
        />
      ) : (
        <QueryState
          loading={query.loading ? 'Loading deployments...' : undefined}
          error={query.error instanceof Error ? query.error.message : undefined}
          onRetry={query.refresh}
        >
          <WorkspacePanel
            title="Deployments"
            description={`${query.data?.items.length ?? 0} authorized records`}
          >
            <DirectoryTable
              label="Deployment directory"
              caption="Offerings deployed for the current institutional operation."
              rows={query.data?.items ?? []}
              rowKey={(row) => row.id}
              columns={[
                {
                  id: 'name',
                  title: 'Deployment',
                  render: (row) => (
                    <Link className="text-link" to={`/deployments/${row.id}`}>
                      <strong>{row.name}</strong>
                    </Link>
                  ),
                },
                {
                  id: 'state',
                  title: 'State',
                  render: (row) => (
                    <span className="status-pill">{row.state}</span>
                  ),
                },
                {
                  id: 'offering',
                  title: 'Offering version',
                  render: (row) => <code>{row.offeringVersionId}</code>,
                },
                {
                  id: 'operation',
                  title: 'Operation',
                  render: (row) => <code>{row.operationId}</code>,
                },
                {
                  id: 'classes',
                  title: 'Classes',
                  render: (row) => (
                    <Link
                      className="text-link"
                      to={`/classes?deployment=${encodeURIComponent(row.id)}`}
                    >
                      Open directory
                    </Link>
                  ),
                },
              ]}
              empty={
                <EmptyState
                  title="No deployments in scope"
                  description="Deploy an approved offering for an authorized operation and site context."
                />
              }
            />
          </WorkspacePanel>

          <WorkspacePanel
            title="Deploy an offering"
            description="Only a verified offering version and approved institutional authorization may be deployed."
          >
            <OperationForm
              fields={[
                {
                  name: 'operationId',
                  label: 'Operation ID',
                  required: true,
                  initialValue: context.operationId,
                },
                {
                  name: 'offeringVersionId',
                  label: 'Offering version ID',
                  required: true,
                  initialValue: search.get('offering') || '',
                },
                {
                  name: 'authorizationId',
                  label: 'Authorization ID',
                  description:
                    'Required when the operation cannot derive an existing authorization.',
                },
                { name: 'name', label: 'Deployment name', required: true },
                {
                  name: 'startsAt',
                  label: 'Starts at',
                  required: true,
                  type: 'datetime-local',
                },
                {
                  name: 'endsAt',
                  label: 'Ends at',
                  required: true,
                  type: 'datetime-local',
                },
              ]}
              submitLabel="Deploy offering"
              onSubmit={async (values) =>
                unwrap(
                  await api.POST('/api/v1/deployments', {
                    headers: apiHeaders(context),
                    body: {
                      operationId: String(values['operationId']),
                      offeringVersionId: String(values['offeringVersionId']),
                      ...(String(values['authorizationId'])
                        ? { authorizationId: String(values['authorizationId']) }
                        : {}),
                      name: String(values['name']),
                      startsAt: new Date(
                        String(values['startsAt']),
                      ).toISOString(),
                      endsAt: new Date(String(values['endsAt'])).toISOString(),
                      idempotencyKey: String(values['idempotencyKey']),
                    },
                  }),
                )
              }
              onSuccess={query.refresh}
            />
          </WorkspacePanel>
        </QueryState>
      )}
    </WorkspaceShell>
  );
}
