import {
  hasWorkspaceExperience,
  type WorkspaceExperience,
} from '@becomuna/sdk';
import type { NotificationWorkspace } from './notification-presentation.js';
import type { SessionData, SessionValue } from './session.js';

type Organization = SessionData['organizations'][number];

/** What the person has selected, and what they could select instead. */
export type WorkspaceSelection = Pick<
  SessionValue,
  'session' | 'contexts' | 'operations' | 'operationId'
>;

/** The one change still needed before a notification's page can open. */
export type WorkspaceStep =
  | { kind: 'context'; id: string }
  | { kind: 'organization'; id: string }
  | { kind: 'operation'; id: string }
  /** It could belong to several; only the person knows which. */
  | { kind: 'choose'; organizations: Organization[] }
  | { kind: 'ready' };

function opens(organization: Organization, kind: WorkspaceExperience) {
  const experiences = organization.experiences ?? [];
  return hasWorkspaceExperience(
    {
      roles: organization.roles ?? [],
      capabilities: [
        ...(experiences.includes('learner') ? ['read_learner'] : []),
        ...(experiences.includes('family') ? ['guardian_relationship'] : []),
      ],
    },
    kind,
  );
}

function fits(organization: Organization, wanted: NotificationWorkspace) {
  return (
    (!wanted.organizationId ||
      organization.organizationId === wanted.organizationId) &&
    (!wanted.operationId ||
      (organization.operationIds ?? []).includes(wanted.operationId)) &&
    (!wanted.experience || opens(organization, wanted.experience))
  );
}

/**
 * The next change of workspace for a notification, one at a time. When no
 * workspace of the person's fits, the page opens as things are and says why
 * it is not available: changing the workspace never grants access.
 */
export function workspaceStep(
  wanted: NotificationWorkspace,
  { session, contexts, operations, operationId }: WorkspaceSelection,
): WorkspaceStep {
  if (!session) return { kind: 'ready' };
  // Notifications are the person's own, never of someone they represent.
  if (session.context.grantKind !== 'self') {
    const own = contexts.find((item) => item.grantKind === 'self');
    if (own) return { kind: 'context', id: own.grantId };
  }
  const { workspace } = session;
  const here =
    (!wanted.organizationId ||
      workspace.organizationId === wanted.organizationId) &&
    (!wanted.operationId ||
      workspace.operationIds.includes(wanted.operationId) ||
      operations.some((item) => item.id === wanted.operationId)) &&
    (!wanted.experience ||
      hasWorkspaceExperience(workspace, wanted.experience));
  if (!here) {
    const others = session.organizations.filter(
      (item) =>
        item.organizationId !== workspace.organizationId && fits(item, wanted),
    );
    const [only] = others;
    if (others.length > 1) return { kind: 'choose', organizations: others };
    if (only) return { kind: 'organization', id: only.organizationId };
  }
  if (
    wanted.operationId &&
    wanted.operationId !== operationId &&
    operations.some((item) => item.id === wanted.operationId)
  )
    return { kind: 'operation', id: wanted.operationId };
  return { kind: 'ready' };
}
