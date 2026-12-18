import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  DashboardLayout,
  DashboardPanel,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  StatusBadge,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { useUnreadNotificationCount } from '../lib/notifications.js';
import {
  readableState as readable,
  workspaceKindLabel,
  workspaceRecordAction,
} from '../lib/workspace-actions.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { LearnerDailyAgenda } from '../components/learner-daily-agenda.js';
import { RecentDestinationsPanel } from '../components/recent-destinations-panel.js';
import { useSdkQuery } from '../lib/query.js';

export function DashboardPage() {
  const { client, session, headers, scopeKey } = useScopedSdk();
  const workspace = useSdkQuery(`${scopeKey}:workspace`, async (signal) => {
    const response = await client.GET('/api/v1/workspaces/me', {
      headers,
      signal,
      ...(session?.workspace.operationId
        ? { params: { query: { operationId: session.workspace.operationId } } }
        : {}),
    });
    return unwrap(response);
  });
  const highlights = useSdkQuery(
    `${scopeKey}:dashboard-highlights`,
    async (signal) => {
      const response = await client.GET('/api/v1/dashboard-highlights', {
        headers,
        signal,
      });
      return unwrap(response);
    },
  );

  const sections = workspace.data
    ? Object.entries(workspace.data.sections).flatMap(([kind, items]) =>
        (items || []).map((item) => ({ ...item, kind })),
      )
    : [];
  const learningClasses = workspace.data?.sections.learning_classes || [];
  const otherWork = sections.filter((item) => item.kind !== 'learning_classes');
  const firstName = session?.actor.givenName || 'there';
  const capabilities = session?.workspace.capabilities ?? [];
  const unread = useUnreadNotificationCount();
  const kinds = new Set(sections.map((item) => item.kind));
  const nextSteps = [
    ...(unread.unread
      ? [
          {
            href: '/notifications',
            label: `Review ${unread.unread} unread notification${unread.unread === 1 ? '' : 's'}`,
          },
        ]
      : []),
    ...(kinds.has('learning_classes')
      ? [{ href: '/learning/assignments', label: 'Check assignments' }]
      : []),
    ...(kinds.has('teaching_classes')
      ? [{ href: '/teaching/gradebook', label: 'Open gradebook' }]
      : []),
    ...(kinds.has('facilitation')
      ? [{ href: '/facilitation', label: 'Open upcoming sessions' }]
      : []),
    ...(kinds.has('dependents')
      ? [{ href: '/family', label: 'View family records' }]
      : []),
    ...(capabilities.includes('write_enrollment')
      ? [{ href: '/enrollments', label: 'Review applications' }]
      : []),
    ...(capabilities.includes('write_catalog') ||
    capabilities.includes('write_enrollment')
      ? [{ href: '/classes', label: 'Manage classes' }]
      : []),
    ...(capabilities.includes('manage_organization') &&
    session?.workspace.organizationId
      ? [
          {
            href: `/organizations/${session.workspace.organizationId}/people`,
            label: 'Manage people and access',
          },
        ]
      : []),
  ];

  return (
    <PageFrame id="main-content" width="dashboard" tabIndex={-1}>
      <PageHeader
        eyebrow="Workspace"
        title={`Welcome, ${firstName}`}
        subtitle={
          session?.workspace.organizationName ||
          'Select an authorized workspace to begin.'
        }
      />
      <QueryState
        loading={workspace.loading ? 'Loading your workspace.' : undefined}
        error={
          workspace.error == null
            ? undefined
            : requestErrorMessage(workspace.error)
        }
        onRetry={() => void workspace.refetch()}
        isEmpty={!workspace.loading && sections.length === 0}
        empty={
          <EmptyState
            title="No assigned work yet"
            description="Classes, applications and duties assigned to you will appear here."
          />
        }
      >
        <DashboardLayout
          primary={
            <>
              {nextSteps.length ? (
                <DashboardPanel
                  title="Next steps"
                  description="Shortcuts for the work in this workspace."
                >
                  <div className="action-row">
                    {nextSteps.map((step) => (
                      <Button
                        key={step.href}
                        asChild
                        variant="outline"
                        size="sm"
                      >
                        <Link to={step.href}>{step.label}</Link>
                      </Button>
                    ))}
                  </div>
                </DashboardPanel>
              ) : null}
              {learningClasses.length ? <LearnerDailyAgenda /> : null}
              <DashboardPanel
                title="My classes"
                description="Classes you are enrolled in."
                action={
                  <Button asChild variant="ghost" size="sm">
                    <Link to="/learning">View all</Link>
                  </Button>
                }
              >
                {learningClasses.length ? (
                  <ul className="workspace-list">
                    {learningClasses.map((item) => (
                      <li key={item.id}>
                        <StatusBadge>{readable(item.state)}</StatusBadge>
                        <Link to={`/learning/classes/${item.details.classId}`}>
                          <strong>{item.title}</strong>
                        </Link>
                        <small>{readable(item.details.creditMode)}</small>
                        <Link to={`/learning/classes/${item.details.classId}`}>
                          Continue learning
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState
                    title="No current classes"
                    description="Classes appear here once your enrollment is confirmed."
                    kind="first-use"
                    actions={
                      <Button asChild variant="outline" size="sm">
                        <Link to="/discover">Find a class</Link>
                      </Button>
                    }
                  />
                )}
              </DashboardPanel>
              <RecentDestinationsPanel />
              {otherWork.length ? (
                <DashboardPanel
                  title="Your work"
                  description="Classes, applications, sessions and family records in this workspace."
                >
                  <ul className="workspace-list">
                    {otherWork.map((item) => {
                      const action = workspaceRecordAction(
                        item.kind,
                        item.details,
                        capabilities,
                      );
                      return (
                        <li key={`${item.kind}-${item.id}`}>
                          <StatusBadge>{readable(item.state)}</StatusBadge>
                          {action ? (
                            <Link to={action.href}>
                              <strong>{item.title}</strong>
                            </Link>
                          ) : (
                            <strong>{item.title}</strong>
                          )}
                          <small>{workspaceKindLabel(item.kind)}</small>
                          {action ? (
                            <Link to={action.href}>{action.label}</Link>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </DashboardPanel>
              ) : null}
              <DashboardPanel
                title="Highlights"
                description="News and updates for this workspace."
              >
                <QueryState
                  loading={
                    highlights.loading ? 'Loading highlights.' : undefined
                  }
                  error={
                    highlights.error instanceof Error
                      ? highlights.error.message
                      : undefined
                  }
                  onRetry={() => void highlights.refetch()}
                  isEmpty={
                    !highlights.loading && highlights.data?.items.length === 0
                  }
                  empty={
                    <EmptyState title="No current highlights" kind="records" />
                  }
                >
                  <ul className="workspace-list">
                    {highlights.data?.items.map((item) => (
                      <li key={item.id}>
                        <strong>{item.title}</strong>
                        {item.link ? (
                          <a href={item.link}>Open highlight</a>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </QueryState>
              </DashboardPanel>
              {session?.workspace.capabilities.includes(
                'manage_organization',
              ) ? (
                <DashboardPanel
                  title="Administration"
                  description="Organization settings, people and sites."
                >
                  <Button asChild variant="outline">
                    <Link to="/organizations">View organizations</Link>
                  </Button>
                </DashboardPanel>
              ) : null}
            </>
          }
        />
      </QueryState>
    </PageFrame>
  );
}
