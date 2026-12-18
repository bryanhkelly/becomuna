import {
  Button,
  EmptyState,
  Panel,
  QueryState,
  RecordList,
  RecordRow,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/** Roles organizations have offered the person and they have not yet accepted. */
export function RoleInvitationsPanel() {
  const { client, scopeKey } = useScopedSdk();
  const invitations = useSdkQuery(
    `${scopeKey}:pending-roles:settings`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/role-invitations', {
          signal,
          params: { query: { limit: 25 } },
        }),
      ),
  );
  const items = invitations.data?.items ?? [];
  return (
    <Panel
      title="Role invitations"
      description="Roles an organization has offered you. A role starts only after you accept it."
    >
      <QueryState
        loading={invitations.loading ? 'Reading your invitations.' : undefined}
        error={
          invitations.error instanceof Error
            ? invitations.error.message
            : undefined
        }
        onRetry={() => void invitations.refetch()}
      >
        {items.length ? (
          <RecordList label="Role invitations" presentation="plain">
            {items.map((invitation) => (
              <RecordRow
                key={invitation.assignmentId}
                title={`${invitation.roleName} at ${invitation.organizationName}`}
                detail={invitation.scopeKind}
              />
            ))}
          </RecordList>
        ) : invitations.data ? (
          <EmptyState
            title="No pending invitations"
            description="When an organization offers you a role, it appears here."
            kind="records"
          />
        ) : null}
        <Button asChild variant="secondary">
          <Link to="/me/role-invitation">
            {items.length
              ? 'Review and accept'
              : 'Enter an invitation reference'}
          </Link>
        </Button>
      </QueryState>
    </Panel>
  );
}
