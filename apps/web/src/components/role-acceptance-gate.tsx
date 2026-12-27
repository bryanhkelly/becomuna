import { PageFrame, Spinner } from '@becomuna/brentwood';
import { useState, type ReactNode } from 'react';
import { unwrap } from '../lib/api.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import {
  deferRoleAcceptance,
  roleAcceptanceDeferred,
} from '../lib/role-acceptance.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { RoleAcceptanceScreen } from './role-acceptance-screen.js';

/**
 * A person whose only roles are still offered meets them before the workspace.
 * Accepting stays deliberate. If the offers cannot be read the workspace opens;
 * Settings lists them too.
 */
function OfferedRoles({ children }: { children: ReactNode }) {
  const { client, session, scopeKey, selectOrganization, reload, signOut } =
    useScopedSdk();
  const [deferred, setDeferred] = useState(false);
  const offers = useSdkQuery(
    `${scopeKey}:pending-roles:entry`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/role-invitations', {
          signal,
          params: { query: { limit: 25 } },
        }),
      ),
  );
  if (!offers.data && offers.loading) {
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <Spinner label="Checking your invitations." />
      </PageFrame>
    );
  }
  const roles = offers.data?.items ?? [];
  const ids = roles.map((role) => role.assignmentId);
  if (!session || !roles.length || deferred || roleAcceptanceDeferred(ids)) {
    return children;
  }
  return (
    <RoleAcceptanceScreen
      givenName={session.actor.givenName}
      roles={roles}
      onAccept={async (role) =>
        unwrap(
          await client.POST(
            '/api/v1/role-assignments/{assignmentId}/acceptance',
            { params: { path: { assignmentId: role.assignmentId } } },
          ),
        )
      }
      onEnter={async (role) => {
        try {
          await selectOrganization(role.organizationId);
        } catch {
          // The role is accepted; restoring the session finds its workspace.
          await reload();
        }
      }}
      onDefer={() => {
        deferRoleAcceptance(ids);
        setDeferred(true);
      }}
      onSignOut={() => void signOut()}
    />
  );
}

export function RoleAcceptanceGate({ children }: { children: ReactNode }) {
  const { session } = useScopedSdk();
  // Any active role gives the person an organization to work in.
  return isPersonalContext(session) && !session?.organizations.length ? (
    <OfferedRoles>{children}</OfferedRoles>
  ) : (
    children
  );
}
