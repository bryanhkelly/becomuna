import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { WorkspaceHomePage as WorkspaceHomeView } from '@becomuna/brentwood/pages';
import { unwrap } from '../lib/api.js';
import { useUnreadNotificationCount } from '../lib/notifications.js';
import { isPersonalContext } from '../lib/personal-context.js';
import {
  readableState as readable,
  workspaceKindLabel,
  workspaceRecordAction,
} from '../lib/workspace-actions.js';
import { LearnerDailyAgenda } from '../components/learner-daily-agenda.js';
import { queryView } from '../lib/page-state.js';
import {
  clearRecentDestinations,
  recentDestinationKindLabels,
  useRecentDestinations,
} from '../lib/recent-destinations.js';
import { useRecentDestinationScope } from '../lib/recent-destination-scope.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import { organizationPeopleHref } from '../lib/my-people-presentation.js';

export function DashboardPage() {
  const { client, session, headers, scopeKey } = useScopedSdk();
  const workspace = useSdkQuery(
    `${scopeKey}:workspace`,
    async (signal) => {
      const response = await client.GET('/api/v1/workspaces/me', {
        headers,
        signal,
        ...(session?.workspace.operationId
          ? {
              params: { query: { operationId: session.workspace.operationId } },
            }
          : {}),
      });
      return unwrap(response);
    },
    { retainOnTransientError: true },
  );
  const highlights = useSdkQuery(
    `${scopeKey}:dashboard-highlights`,
    async (signal) => {
      const response = await client.GET('/api/v1/dashboard-highlights', {
        headers,
        signal,
      });
      return unwrap(response);
    },
    { retainOnTransientError: true },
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
  const recentScope = useRecentDestinationScope();
  const recent = useRecentDestinations(recentScope);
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
    ...(isPersonalContext(session)
      ? [{ href: '/work', label: 'Open Work queue' }]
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
            href: organizationPeopleHref(session.workspace.organizationId),
            label: 'Manage people and access',
          },
        ]
      : []),
    { href: '/intelligence', label: 'View reporting' },
  ];

  return (
    <WorkspaceHomeView
      frameId="main-content"
      givenName={firstName}
      {...(session?.workspace.organizationName
        ? { organizationName: session.workspace.organizationName }
        : {})}
      workspace={queryView(
        workspace,
        'Loading your workspace.',
        'The request could not be completed.',
      )}
      onRetry={() => void workspace.refetch()}
      nextSteps={nextSteps}
      learnerAgenda={<LearnerDailyAgenda />}
      learningClasses={learningClasses.map((item) => ({
        id: item.id,
        title: item.title,
        state: readable(item.state),
        creditMode: readable(item.details.creditMode),
        href: recordPath({
          kind: 'class',
          classId: item.details.classId,
          view: { as: 'learner' },
        }),
      }))}
      allClassesHref="/learning"
      findClassHref="/discover"
      recentDestinations={recent.map((item) => ({
        href: item.path,
        label: item.label,
        kindLabel: recentDestinationKindLabels[item.kind],
      }))}
      onClearRecentDestinations={() => clearRecentDestinations(recentScope)}
      otherWork={otherWork.map((item) => ({
        key: `${item.kind}-${item.id}`,
        title: item.title,
        state: readable(item.state),
        kindLabel: workspaceKindLabel(item.kind),
        ...(() => {
          const action = workspaceRecordAction(
            item.kind,
            item.details,
            capabilities,
            item.id,
          );
          return action ? { action } : {};
        })(),
      }))}
      highlights={queryView(highlights, 'Loading highlights.')}
      highlightItems={(highlights.data?.items ?? []).map((item) => ({
        id: item.id,
        title: item.title,
        ...(item.link ? { href: item.link } : {}),
      }))}
      onRetryHighlights={() => void highlights.refetch()}
      {...(capabilities.includes('manage_organization')
        ? { organizationsHref: '/organizations' }
        : {})}
    />
  );
}
