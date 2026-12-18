import { ActionDialog, Notice } from '@becomuna/brentwood';
import { useState, type ReactNode } from 'react';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

interface Target {
  personId: string;
  name: string;
}

/**
 * "Sign out everywhere" for an organization administrator, for a lost device
 * or a compromised account. The server checks that the administrator manages
 * the organization the person holds a role in, refuses their own account,
 * records each ended session and tells the person it happened.
 */
export function useOrganizationAccountSignOut(organizationId: string): {
  start: (target: Target) => void;
  dialog: ReactNode;
  outcome: ReactNode;
} {
  const { client } = useScopedSdk();
  const [target, setTarget] = useState<Target>();
  const [done, setDone] = useState<{ name: string; count: number }>();
  const command = useSdkMutation<{ revokedCount: number }>();

  async function confirm() {
    if (!target) return;
    const { personId, name } = target;
    const accepted = await command.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/accounts/{personId}/sign-out',
            {
              headers: { 'x-becomuna-organization': organizationId },
              params: { path: { organizationId, personId } },
            },
          ),
        ),
      { intent: `sign-out-everywhere:${organizationId}:${personId}` },
    );
    if (accepted) {
      setDone({ name, count: accepted.revokedCount });
      setTarget(undefined);
    }
  }

  const outcome =
    command.error !== undefined ? (
      <Notice tone="danger">
        {requestErrorMessage(
          command.error,
          'The person could not be signed out. Try again.',
        )}
      </Notice>
    ) : done ? (
      <Notice tone="success">
        {done.count === 0
          ? `${done.name} was not signed in anywhere.`
          : `Signed ${done.name} out of ${done.count} ${done.count === 1 ? 'session' : 'sessions'}. They have been notified.`}
      </Notice>
    ) : null;

  const dialog = (
    <ActionDialog
      open={target !== undefined}
      title={`Sign ${target?.name ?? 'this person'} out everywhere?`}
      description="Every device this person is signed in on is signed out now. Their account, roles and records are not changed, and they can sign in again."
      confirmLabel="Sign out everywhere"
      destructive
      pending={command.pending}
      pendingLabel="Signing out"
      onConfirm={() => void confirm()}
      onClose={() => {
        if (!command.pending) setTarget(undefined);
      }}
    />
  );

  return {
    start: (next) => {
      setDone(undefined);
      setTarget(next);
    },
    dialog,
    outcome,
  };
}
