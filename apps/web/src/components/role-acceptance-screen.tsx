import {
  Button,
  Inline,
  PageFrame,
  PageHeader,
  Panel,
  Stack,
} from '@becomuna/brentwood';
import { useEffect, useState } from 'react';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';

export interface OfferedRole {
  assignmentId: string;
  roleName: string;
  organizationId: string;
  organizationName: string;
}

/** Full-screen step between signing in and the workspace. */
export function RoleAcceptanceScreen({
  givenName,
  roles,
  onAccept,
  onEnter,
  onDefer,
  onSignOut,
}: {
  givenName: string;
  roles: readonly OfferedRole[];
  onAccept: (role: OfferedRole) => Promise<unknown>;
  /** Opens the workspace of the role accepted last. */
  onEnter: (role: OfferedRole) => Promise<void>;
  onDefer: () => void;
  onSignOut: () => void;
}) {
  const [accepted, setAccepted] = useState<readonly OfferedRole[]>([]);
  const [active, setActive] = useState('');
  const command = useSdkMutation<unknown>();
  const remaining = roles.filter(
    (role) => !accepted.some((item) => item.assignmentId === role.assignmentId),
  );
  const lastAccepted = accepted.at(-1);

  useEffect(() => {
    document.querySelector<HTMLElement>('#main-content h1')?.focus();
  }, []);

  function accept(role: OfferedRole) {
    setActive(role.assignmentId);
    void command.execute(() => onAccept(role), {
      intent: role.assignmentId,
      onAccepted: async () => {
        // The last role stays on screen, busy, until its workspace opens.
        if (remaining.length > 1) setAccepted((items) => [...items, role]);
        else await onEnter(role);
      },
    });
  }

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <PageHeader
        title={`Welcome, ${givenName}`}
        subtitle={
          remaining.length === 1
            ? 'One more step: accept your role to get started.'
            : 'One more step: accept your roles to get started.'
        }
      />
      <Stack gap="standard">
        {remaining.map((role) => (
          <Panel
            key={role.assignmentId}
            title={role.organizationName}
            description={`You have been invited as ${role.roleName}. Your role starts when you accept it.`}
          >
            <Button
              disabled={command.pending}
              loading={command.pending && active === role.assignmentId}
              loadingLabel="Accepting role"
              onClick={() => accept(role)}
            >
              {`Accept ${role.roleName} at ${role.organizationName}`}
            </Button>
          </Panel>
        ))}
        <MutationNotice
          error={command.error}
          refreshError={command.refreshError}
        />
        <Inline>
          <Button
            variant="ghost"
            disabled={command.pending}
            onClick={() => {
              onDefer();
              if (lastAccepted) void onEnter(lastAccepted);
            }}
          >
            Not now
          </Button>
          <Button
            variant="ghost"
            disabled={command.pending}
            onClick={onSignOut}
          >
            Sign out
          </Button>
        </Inline>
      </Stack>
    </PageFrame>
  );
}
