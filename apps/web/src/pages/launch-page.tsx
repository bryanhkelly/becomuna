import {
  LaunchWorkspacePage as LaunchWorkspaceView,
  type LaunchEntry as LaunchEntryView,
  type LaunchOverview,
} from '@becomuna/brentwood';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { LaunchFoundationWorkspace } from '../components/launch-foundation-workspace.js';
import {
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { commandState, queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

type SiteScope = {
  organizationId: string;
  operationId: string;
  siteId: string;
};

/**
 * The pinned Brentwood build types `frameId` as absent on the entry and
 * overview variants, although both render it as the page frame id (fixed in
 * Brentwood's launch-workspace-page.tsx; drop this once that build is pinned).
 */
const mainContentFrame = { frameId: 'main-content' } as unknown as Record<
  never,
  never
>;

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
  const { client, scopeKey } = useScopedSdk();
  const navigate = useNavigate();
  const headers = { 'x-becomuna-organization': organizationId };
  const site = useSdkQuery(
    scopeKey + ':launch-site:' + organizationId + ':' + siteId,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/sites/{siteId}',
          { headers, signal, params: { path: { organizationId, siteId } } },
        ),
      ),
  );
  const operationId = site.data?.operationId;
  const scope = operationId
    ? { organizationId, siteId, operationId }
    : undefined;

  // A site's open launch continues in its guided studio.
  const current = useSdkQuery(
    scopeKey +
      ':launch-current:' +
      organizationId +
      ':' +
      siteId +
      ':' +
      (operationId ?? ''),
    async (signal) =>
      scope
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/current',
              { headers, signal, params: { path: scope } },
            ),
          )
        : undefined,
  );
  const openLaunchId = current.data?.launchId;
  useEffect(() => {
    if (scope && openLaunchId)
      void navigate(launchHref(scope, openLaunchId) + '/studio', {
        replace: true,
      });
  });

  const createForm = useAdministrationForm<Record<string, never>>({
    initial: {},
    validate: () => ({}),
    submit: async (_draft, idempotencyKey) => {
      if (!scope) throw new Error('The site is not loaded.');
      const record = unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches',
          { headers, params: { path: scope }, body: { idempotencyKey } },
        ),
      );
      void navigate(launchHref(scope, record.id) + '/studio');
      return record;
    },
  });
  const openForm = useAdministrationForm({
    initial: { launchId: '' },
    validate: (draft) =>
      formErrors<{ launchId: string }>({
        launchId: requiredError(draft.launchId.trim()),
      }),
    submit: async (draft) => {
      if (!scope) throw new Error('The site is not loaded.');
      const launchId = draft.launchId.trim();
      const record = unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/overview',
          { headers, params: { path: { ...scope, launchId } } },
        ),
      );
      void navigate(launchHref(scope, record.id));
      return record;
    },
  });

  const entry: LaunchEntryView = {
    siteSettingsHref: `/organizations/${organizationId}/sites/${siteId}/settings`,
    site: queryView(site, 'Loading site.'),
    onRetrySite: () => void site.refetch(),
    ...(site.data
      ? {
          details: {
            name: site.data.name,
            timezone: site.data.timezone,
            status: site.data.status,
          },
        }
      : {}),
    ...(scope ? { createForm, openForm } : {}),
  };
  return <LaunchWorkspaceView {...mainContentFrame} entry={entry} />;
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
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': scope.organizationId };
  const params = { path: { ...scope, launchId } };
  const key = `${scopeKey}:launch:${launchHref(scope, launchId)}`;
  const [cursor, setCursor] = useState<string>();
  const [historyCursor, setHistoryCursor] = useState<string>();
  const [completingTaskId, setCompletingTaskId] = useState<string>();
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

  function refresh() {
    void overview.refetch();
    void readiness.refetch();
    void tasks.refetch();
    void history.refetch();
  }

  const completion = useSdkMutation<unknown>();
  function completeTask(taskId: string) {
    if (completion.pending) return;
    setCompletingTaskId(taskId);
    void completion.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/tasks/{taskId}/completion',
            { headers, params: { path: { ...params.path, taskId } } },
          ),
        ),
      { intent: taskId, onAccepted: refresh },
    );
  }

  const dependencyForm = useAdministrationForm({
    initial: { taskId: '', prerequisiteId: '' },
    validate: (draft) =>
      formErrors<{ taskId: string; prerequisiteId: string }>({
        taskId: requiredError(draft.taskId.trim()),
        prerequisiteId: requiredError(draft.prerequisiteId.trim()),
      }),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/tasks/{taskId}/dependencies',
          {
            headers,
            params: {
              path: { ...params.path, taskId: draft.taskId.trim() },
            },
            body: {
              prerequisiteId: draft.prerequisiteId.trim(),
              idempotencyKey,
            },
          },
        ),
      ),
    onAccepted: refresh,
  });
  const taskForm = useAdministrationForm({
    initial: { title: '' },
    validate: (draft) =>
      formErrors<{ title: string }>({
        title: requiredError(draft.title.trim()),
      }),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/tasks',
          {
            headers,
            params,
            body: { title: draft.title.trim(), idempotencyKey },
          },
        ),
      ),
    onAccepted: refresh,
  });

  const loaded = Boolean(overview.data && !overview.error);
  const nextCursor = tasks.data?.nextCursor;
  const historyNext = history.data?.nextCursor;
  const view: LaunchOverview = {
    links: {
      siteLaunchHref: `/organizations/${scope.organizationId}/sites/${scope.siteId}/launch`,
      websiteHref: `/organizations/${scope.organizationId}/operations/${scope.operationId}/sites/${scope.siteId}/website`,
      templatesHref: '/website-templates',
      catalogHref: '/catalog',
    },
    overview: queryView(overview, 'Loading launch.'),
    onRetryOverview: () => void overview.refetch(),
    ...(overview.data
      ? {
          stages: overview.data.stages,
          blockers: overview.data.blockers,
        }
      : {}),
    ...(loaded
      ? {
          studio: (
            <LaunchFoundationWorkspace
              target={params.path}
              studioHref={launchHref(scope, launchId) + '/studio'}
            />
          ),
          dependencyForm,
          taskForm,
        }
      : {}),
    readiness: queryView(readiness, 'Loading readiness.'),
    onRetryReadiness: () => void readiness.refetch(),
    ...(readiness.data
      ? {
          readinessSummary: {
            completed: readiness.data.completedTasks,
            total: readiness.data.totalTasks,
            blocked: readiness.data.blockedTasks,
          },
        }
      : {}),
    tasks: queryView(tasks, 'Loading tasks.'),
    taskItems: (tasks.data?.items ?? []).map((task) => ({
      id: task.id,
      title: task.title,
      state: task.state,
      completed: task.state === 'completed',
    })),
    onRetryTasks: () => void tasks.refetch(),
    taskPaging: {
      ...(cursor && !tasks.loading
        ? { onFirstPage: () => setCursor(undefined) }
        : {}),
      ...(nextCursor && !tasks.loading
        ? { onNextPage: () => setCursor(nextCursor) }
        : {}),
    },
    onCompleteTask: completeTask,
    completion: commandState(
      completion,
      'Launch task completed.',
      'Task was not completed.',
    ),
    ...(completingTaskId ? { completingTaskId } : {}),
    history: queryView(history, 'Loading task history.'),
    historyItems: (history.data?.items ?? []).map((event) => ({
      id: event.id,
      action: event.action,
      occurred: formatDateTime(event.occurredAt),
      taskId: event.taskId,
      actorId: event.actorId,
    })),
    onRetryHistory: () => void history.refetch(),
    historyPaging: {
      ...(historyCursor && !history.loading
        ? { onFirstPage: () => setHistoryCursor(undefined) }
        : {}),
      ...(historyNext && !history.loading
        ? { onNextPage: () => setHistoryCursor(historyNext) }
        : {}),
    },
  };
  return <LaunchWorkspaceView {...mainContentFrame} overview={view} />;
}
