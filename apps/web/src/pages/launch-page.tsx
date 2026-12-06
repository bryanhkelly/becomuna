import { formatDateTime } from '../lib/format.js';
import {
  ActionDialog,
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { OperationForm, formText } from '../components/operation-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type SiteScope = {
  organizationId: string;
  operationId: string;
  siteId: string;
};

function launchHref(scope: SiteScope, launchId: string) {
  return `/organizations/${scope.organizationId}/operations/${scope.operationId}/sites/${scope.siteId}/launches/${launchId}`;
}

export function LaunchEntryPage() {
  const { organizationId = '', siteId = '' } = useParams();
  const { scopeKey } = useSession();
  return (
    <LaunchEntry
      key={`${scopeKey}:${organizationId}:${siteId}`}
      organizationId={organizationId}
      siteId={siteId}
    />
  );
}

function LaunchEntry({
  organizationId,
  siteId,
}: {
  organizationId: string;
  siteId: string;
}) {
  const { context } = useApiContext();
  const { scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const navigate = useNavigate();
  const headers = { 'x-becomuna-organization': organizationId };
  const operations = useSdkQuery(
    `${scopeKey}:launch-operations:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/organizations/{organizationId}/operations', {
          headers,
          signal,
          params: { path: { organizationId }, query: { limit: 99 } },
        }),
      ),
  );
  const options = (operations.data?.items || []).map((item) => ({
    label: item.name,
    value: item.id,
  }));
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader eyebrow="Launch Studio" title="Site launch" />
      <Link to={`/organizations/${organizationId}`}>Back to organization</Link>
      <QueryState
        loading={operations.loading ? 'Loading operations.' : undefined}
        error={
          operations.error instanceof Error
            ? operations.error.message
            : undefined
        }
        onRetry={() => void operations.refetch()}
        isEmpty={!operations.loading && options.length === 0}
        empty={<EmptyState title="No available operations" kind="records" />}
      >
        {options.length ? (
          <>
            <WorkspaceNotice tone="info">
              Select the operation that owns this site. The server validates the
              complete organization, operation and site scope. Existing launch
              discovery is not yet exposed by the API.
            </WorkspaceNotice>
            <WorkspacePanel title="Establish a launch">
              <OperationForm
                fields={[
                  {
                    name: 'operationId',
                    label: 'Operation',
                    type: 'select',
                    options,
                    required: true,
                  },
                ]}
                submitLabel="Create launch"
                onSubmit={async (values) => {
                  const scope = {
                    organizationId,
                    siteId,
                    operationId: formText(values['operationId']),
                  };
                  const record = unwrap(
                    await client.POST(
                      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches',
                      {
                        headers,
                        params: { path: scope },
                        body: {
                          idempotencyKey: formText(values['idempotencyKey']),
                        },
                      },
                    ),
                  );
                  void navigate(launchHref(scope, record.id));
                  return record;
                }}
              />
            </WorkspacePanel>
            <WorkspacePanel title="Open an existing launch">
              <OperationForm
                fields={[
                  {
                    name: 'operationId',
                    label: 'Operation',
                    type: 'select',
                    options,
                    required: true,
                  },
                  { name: 'launchId', label: 'Launch ID', required: true },
                ]}
                submitLabel="Open launch"
                onSubmit={async (values) => {
                  const scope = {
                    organizationId,
                    siteId,
                    operationId: formText(values['operationId']),
                  };
                  const launchId = formText(values['launchId']).trim();
                  const record = unwrap(
                    await client.GET(
                      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/overview',
                      { headers, params: { path: { ...scope, launchId } } },
                    ),
                  );
                  void navigate(launchHref(scope, record.id));
                  return record;
                }}
              />
            </WorkspacePanel>
          </>
        ) : null}
      </QueryState>
    </PageFrame>
  );
}

export function LaunchWorkspacePage() {
  const {
    organizationId = '',
    operationId = '',
    siteId = '',
    launchId = '',
  } = useParams();
  const { scopeKey } = useSession();
  const scope = { organizationId, operationId, siteId };
  return (
    <LaunchWorkspace
      key={`${scopeKey}:${launchHref(scope, launchId)}`}
      scope={scope}
      launchId={launchId}
    />
  );
}

function LaunchWorkspace({
  scope,
  launchId,
}: {
  scope: SiteScope;
  launchId: string;
}) {
  const { context } = useApiContext();
  const { scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const headers = { 'x-becomuna-organization': scope.organizationId };
  const params = { path: { ...scope, launchId } };
  const key = `${scopeKey}:launch:${launchHref(scope, launchId)}`;
  const [cursor, setCursor] = useState<string>();
  const [historyCursor, setHistoryCursor] = useState<string>();
  const [completing, setCompleting] = useState<string>();
  const [confirmTask, setConfirmTask] = useState<string>();
  const [taskError, setTaskError] = useState<string>();
  const overview = useSdkQuery(`${key}:overview`, async (signal) =>
    unwrap(
      await client.GET(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/overview',
        { headers, params, signal },
      ),
    ),
  );
  const readiness = useSdkQuery(`${key}:readiness`, async (signal) =>
    unwrap(
      await client.GET(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/readiness',
        { headers, params, signal },
      ),
    ),
  );
  const tasks = useSdkQuery(
    `${key}:tasks:${cursor || 'first'}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/tasks',
          {
            headers,
            signal,
            params: {
              ...params,
              query: { limit: 50, ...(cursor ? { cursor } : {}) },
            },
          },
        ),
      ),
  );

  const history = useSdkQuery(
    `${key}:history:${historyCursor || 'first'}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/task-history',
          {
            headers,
            signal,
            params: {
              ...params,
              query: {
                limit: 50,
                ...(historyCursor ? { cursor: historyCursor } : {}),
              },
            },
          },
        ),
      ),
  );

  async function completeTask(taskId: string) {
    if (completing) {
      return;
    }
    setCompleting(taskId);
    setTaskError(undefined);
    try {
      unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/tasks/{taskId}/completion',
          { headers, params: { path: { ...params.path, taskId } } },
        ),
      );
      setConfirmTask(undefined);
      refresh();
    } catch (error) {
      setTaskError(
        error instanceof Error ? error.message : 'Task was not completed.',
      );
    } finally {
      setCompleting(undefined);
    }
  }

  function refresh() {
    void overview.refetch();
    void readiness.refetch();
    void tasks.refetch();
    void history.refetch();
  }

  const stages = overview.data?.stages;
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Launch Studio"
        title="Launch overview"
        subtitle="Readiness and lifecycle state are determined by the canonical API."
      />
      <nav aria-label="Launch navigation" className="action-row">
        <Link
          to={`/organizations/${scope.organizationId}/sites/${scope.siteId}/launch`}
        >
          Site launch
        </Link>
        <Link
          to={`/organizations/${scope.organizationId}/operations/${scope.operationId}/sites/${scope.siteId}/website`}
        >
          Website &amp; Brand
        </Link>
        <Link to="/website-templates">Website templates</Link>
        <Link to="/catalog">Program catalog</Link>
      </nav>
      <QueryState
        loading={overview.loading ? 'Loading launch.' : undefined}
        error={
          overview.error instanceof Error ? overview.error.message : undefined
        }
        onRetry={() => void overview.refetch()}
      >
        {stages ? (
          <div className="operations-grid">
            <WorkspacePanel title="Overview">
              <p>State: {stages.overview.state}</p>
            </WorkspacePanel>
            <WorkspacePanel title="Establish">
              <p>Ready: {stages.establish.ready ? 'Yes' : 'No'}</p>
              <p>Qualified: {stages.establish.qualified ? 'Yes' : 'No'}</p>
            </WorkspacePanel>
            <WorkspacePanel title="Introduce">
              <p>Ready: {stages.introduce.ready ? 'Yes' : 'No'}</p>
              <p>Published: {stages.introduce.published ? 'Yes' : 'No'}</p>
            </WorkspacePanel>
            <WorkspacePanel title="Prepare">
              <p>Ready: {stages.prepare.ready ? 'Yes' : 'No'}</p>
            </WorkspacePanel>
            <WorkspacePanel title="Open">
              <p>Ready: {stages.open.ready ? 'Yes' : 'No'}</p>
              <p>
                Enrollment available:{' '}
                {stages.open.enrollmentAvailable ? 'Yes' : 'No'}
              </p>
            </WorkspacePanel>
            <WorkspacePanel title="Blockers">
              {overview.data?.blockers.length ? (
                <ul>
                  {overview.data.blockers.map((blocker, index) => (
                    <li key={`${index}:${blocker}`}>{blocker}</li>
                  ))}
                </ul>
              ) : (
                <p>No blockers returned.</p>
              )}
            </WorkspacePanel>
          </div>
        ) : null}
      </QueryState>
      {overview.data && !overview.error ? (
        <>
          <WorkspacePanel title="Readiness">
            <QueryState
              loading={readiness.loading ? 'Loading readiness.' : undefined}
              error={
                readiness.error instanceof Error
                  ? readiness.error.message
                  : undefined
              }
              onRetry={() => void readiness.refetch()}
            >
              {readiness.data ? (
                <p>
                  {readiness.data.completedTasks} of {readiness.data.totalTasks}{' '}
                  tasks complete; {readiness.data.blockedTasks} blocked.
                </p>
              ) : null}
            </QueryState>
          </WorkspacePanel>
          <WorkspacePanel title="Launch tasks">
            {taskError ? (
              <WorkspaceNotice tone="danger" announcement="assertive">
                {taskError}
              </WorkspaceNotice>
            ) : null}
            <QueryState
              loading={tasks.loading ? 'Loading tasks.' : undefined}
              error={
                tasks.error instanceof Error ? tasks.error.message : undefined
              }
              onRetry={() => void tasks.refetch()}
              isEmpty={!tasks.loading && tasks.data?.items.length === 0}
              empty={<EmptyState title="No launch tasks" kind="records" />}
            >
              <ul className="workspace-list">
                {tasks.data?.items.map((task) => (
                  <li key={task.id}>
                    <strong>{task.title}</strong>
                    <span>{task.state}</span>
                    <small>Task reference: {task.id}</small>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        Boolean(completing) ||
                        tasks.loading ||
                        task.state === 'completed'
                      }
                      loading={completing === task.id}
                      onClick={() => setConfirmTask(task.id)}
                    >
                      Mark complete
                    </Button>
                  </li>
                ))}
              </ul>
              <div className="action-row">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!cursor || tasks.loading}
                  onClick={() => setCursor(undefined)}
                >
                  First page
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!tasks.data?.nextCursor || tasks.loading}
                  onClick={() => setCursor(tasks.data?.nextCursor || undefined)}
                >
                  Next page
                </Button>
              </div>
            </QueryState>
          </WorkspacePanel>
          <WorkspacePanel title="Task dependencies">
            <OperationForm
              fields={[
                {
                  name: 'taskId',
                  label: 'Task reference',
                  required: true,
                },
                {
                  name: 'prerequisiteId',
                  label: 'Prerequisite task reference',
                  required: true,
                },
              ]}
              submitLabel="Add prerequisite"
              onSubmit={async (values) =>
                unwrap(
                  await client.POST(
                    '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/tasks/{taskId}/dependencies',
                    {
                      headers,
                      params: {
                        path: {
                          ...params.path,
                          taskId: formText(values['taskId']).trim(),
                        },
                      },
                      body: {
                        prerequisiteId: formText(
                          values['prerequisiteId'],
                        ).trim(),
                        idempotencyKey: formText(values['idempotencyKey']),
                      },
                    },
                  ),
                )
              }
              onSuccess={refresh}
            />
          </WorkspacePanel>
          <WorkspacePanel title="Task history">
            <QueryState
              loading={history.loading ? 'Loading task history.' : undefined}
              error={
                history.error instanceof Error
                  ? history.error.message
                  : undefined
              }
              onRetry={() => void history.refetch()}
              isEmpty={!history.loading && history.data?.items.length === 0}
              empty={<EmptyState title="No task history" kind="records" />}
            >
              <ul className="workspace-list">
                {history.data?.items.map((event) => (
                  <li key={event.id}>
                    <strong>{event.action}</strong>
                    <span>{formatDateTime(event.occurredAt)}</span>
                    <small>Task: {event.taskId}</small>
                    <small>Actor: {event.actorId}</small>
                  </li>
                ))}
              </ul>
              <div className="action-row">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!historyCursor || history.loading}
                  onClick={() => setHistoryCursor(undefined)}
                >
                  First page
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!history.data?.nextCursor || history.loading}
                  onClick={() =>
                    setHistoryCursor(history.data?.nextCursor || undefined)
                  }
                >
                  Next page
                </Button>
              </div>
            </QueryState>
          </WorkspacePanel>
          <WorkspacePanel title="Create launch task">
            <OperationForm
              fields={[{ name: 'title', label: 'Task title', required: true }]}
              submitLabel="Create task"
              onSubmit={async (values) =>
                unwrap(
                  await client.POST(
                    '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/tasks',
                    {
                      headers,
                      params,
                      body: {
                        title: formText(values['title']).trim(),
                        idempotencyKey: formText(values['idempotencyKey']),
                      },
                    },
                  ),
                )
              }
              onSuccess={refresh}
            />
          </WorkspacePanel>
        </>
      ) : null}
      <ActionDialog
        open={Boolean(confirmTask)}
        title="Mark launch task complete?"
        description="Confirm completion of the selected launch task."
        confirmLabel="Mark complete"
        pending={Boolean(completing)}
        onConfirm={() => {
          if (confirmTask) void completeTask(confirmTask);
        }}
        onClose={() => setConfirmTask(undefined)}
      >
        {taskError ? (
          <WorkspaceNotice tone="danger">{taskError}</WorkspaceNotice>
        ) : null}
      </ActionDialog>
    </PageFrame>
  );
}
