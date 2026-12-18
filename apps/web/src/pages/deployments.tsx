import {
  Button,
  DirectoryTable,
  EmptyState,
  QueryState,
  Panel,
  WorkspaceShell,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { OperationForm } from '../components/operation-form';
import { apiHeaders, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { recordPath } from '../lib/record-routes.js';

export function DeploymentsPage() {
  const { scopeKey } = useSession();
  return <DeploymentWorkspace key={scopeKey} />;
}

function DeploymentWorkspace() {
  const { context, configured, client: api } = useApiContext();
  const { scopeKey } = useSession();
  const [search] = useSearchParams();
  const [cursor, setCursor] = useState<string>();
  const [offeringCursor, setOfferingCursor] = useState<string>();
  const query = useSdkQuery(
    `${scopeKey}:deployments:${cursor || 'first'}`,
    async (signal) =>
      unwrap(
        await api.GET('/api/v1/deployments', {
          params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
          headers: apiHeaders(context),
          signal,
        }),
      ),
  );
  const offerings = useSdkQuery(
    `${scopeKey}:deployment-offerings:${offeringCursor || 'first'}`,
    async (signal) =>
      unwrap(
        await api.GET('/api/v1/offerings', {
          params: {
            query: {
              limit: 50,
              ...(offeringCursor ? { cursor: offeringCursor } : {}),
            },
          },
          headers: apiHeaders(context),
          signal,
        }),
      ),
  );
  const offeringOptions = (offerings.data?.items || [])
    .filter((item) => item.versionState === 'published')
    .map((item) => ({
      label: item.title + ' (revision ' + item.revision + ')',
      value: item.offeringVersionId,
    }));
  const selected = search.get('offering') || '';
  function refresh() {
    void query.refetch();
    void offerings.refetch();
  }

  return (
    <WorkspaceShell
      title="Institutional deployments"
      subtitle="Local operating authority is a separate fact from publication, qualification, entitlement, or site discovery."
      width="wide"
      actions={
        <Button type="button" variant="secondary" onClick={refresh}>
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
          onRetry={refresh}
        >
          <Panel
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
                    <Link
                      to={recordPath({
                        kind: 'deployment',
                        deploymentId: row.id,
                      })}
                    >
                      <strong>{row.name}</strong>
                    </Link>
                  ),
                },
                {
                  id: 'state',
                  title: 'State',
                  render: (row) => <StatusBadge>{row.state}</StatusBadge>,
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
          </Panel>

          <Panel
            title="Deploy an offering"
            description="Only a verified offering version and approved institutional authorization may be deployed."
          >
            <QueryState
              loading={
                offerings.loading ? 'Loading offering versions.' : undefined
              }
              error={
                offerings.error instanceof Error
                  ? offerings.error.message
                  : undefined
              }
              onRetry={() => void offerings.refetch()}
            >
              {!offerings.loading &&
              !offerings.error &&
              context.operationId &&
              offeringOptions.length ? (
                <OperationForm
                  key={`${offeringCursor || 'first'}:${selected}`}
                  fields={[
                    {
                      name: 'offeringVersionId',
                      label: 'Published offering version',
                      type: 'select',
                      options: offeringOptions,
                      required: true,
                      initialValue: offeringOptions.some(
                        (option) => option.value === selected,
                      )
                        ? selected
                        : '',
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
                  onSubmit={async (values) => {
                    const offeringVersionId = String(
                      values['offeringVersionId'],
                    );
                    if (
                      !offeringOptions.some(
                        (option) => option.value === offeringVersionId,
                      )
                    ) {
                      throw new Error(
                        'Select an available published offering version.',
                      );
                    }
                    const startsAt = new Date(String(values['startsAt']));
                    const endsAt = new Date(String(values['endsAt']));
                    if (!(endsAt.getTime() > startsAt.getTime())) {
                      throw new Error('End time must follow start time.');
                    }
                    return unwrap(
                      await api.POST('/api/v1/deployments', {
                        headers: apiHeaders(context),
                        body: {
                          operationId: context.operationId,
                          offeringVersionId,
                          ...(String(values['authorizationId'])
                            ? {
                                authorizationId: String(
                                  values['authorizationId'],
                                ),
                              }
                            : {}),
                          name: String(values['name']),
                          startsAt: startsAt.toISOString(),
                          endsAt: endsAt.toISOString(),
                          idempotencyKey: String(values['idempotencyKey']),
                        },
                      }),
                    );
                  }}
                  onSuccess={() => {
                    setCursor(undefined);
                    refresh();
                  }}
                />
              ) : null}
              {!context.operationId ? (
                <EmptyState title="Select an authorized operation" />
              ) : null}
              {!offerings.loading &&
              !offerings.error &&
              !offeringOptions.length ? (
                <EmptyState title="No published offering versions on this page" />
              ) : null}
              <div className="action-row">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!offeringCursor || offerings.loading}
                  onClick={() => setOfferingCursor(undefined)}
                >
                  First offerings page
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!offerings.data?.nextCursor || offerings.loading}
                  onClick={() =>
                    setOfferingCursor(offerings.data?.nextCursor || undefined)
                  }
                >
                  Next offerings page
                </Button>
              </div>
            </QueryState>
          </Panel>
        </QueryState>
      )}
    </WorkspaceShell>
  );
}
