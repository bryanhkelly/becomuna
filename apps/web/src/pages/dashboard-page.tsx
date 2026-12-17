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
import { requestErrorMessage } from '../lib/api-error.js';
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
  const firstName = session?.actor.givenName || 'there';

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
        loading={
          workspace.loading ? 'Loading your authorized workspace.' : undefined
        }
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
            description="This workspace will show only resources authorized for the current account and context."
          />
        }
      >
        <DashboardLayout
          primary={
            <>
              <DashboardPanel
                title="My Classes"
                description="Native Class placements authorized for the active account context."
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
                        <StatusBadge>{item.state}</StatusBadge>
                        <Link to={`/learning/classes/${item.details.classId}`}>
                          <strong>{item.title}</strong>
                        </Link>
                        <small>{item.details.creditMode}</small>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState
                    title="No current Classes"
                    description="When you enroll in a Class, it will appear here."
                    kind="first-use"
                    actions={
                      <Button asChild variant="outline" size="sm">
                        <Link to="/discover">Find a Class</Link>
                      </Button>
                    }
                  />
                )}
              </DashboardPanel>
              <RecentDestinationsPanel />
              <DashboardPanel
                title="Authorized work"
                description="Other records and activities returned for this exact workspace."
              >
                <ul className="workspace-list">
                  {sections.map((item) => (
                    <li key={`${item.kind}-${item.id}`}>
                      <StatusBadge>{item.state}</StatusBadge>
                      <strong>{item.title}</strong>
                      <small>{item.kind.replaceAll('_', ' ')}</small>
                    </li>
                  ))}
                </ul>
              </DashboardPanel>
              <DashboardPanel
                title="Highlights"
                description="Authorized workspace highlights."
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
                  description="Supported organization actions."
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
