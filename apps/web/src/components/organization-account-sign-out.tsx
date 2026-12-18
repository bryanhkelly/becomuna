import {
  ActionDialog,
  Notice,
  type PageCommandState,
} from '@becomuna/brentwood';
import { useState, type ReactNode } from 'react';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

interface Target {
  personId: string;
  name: string;
}

/** The "Sign out everywhere" command as page state: who is being confirmed
 * and the command's outcome, for a page export that frames the dialog. */
export interface OrganizationAccountSignOutState {
  /** The person awaiting confirmation. */
  target: Target | undefined;
  command: PageCommandState;
  start: (target: Target) => void;
  confirm: () => void;
  cancel: () => void;
}

/**
 * "Sign out everywhere" for an organization administrator, for a lost device
 * or a compromised account. The server checks that the administrator manages
 * the organization the person holds a role in, refuses their own account,
 * records each ended session and tells the person it happened.
 */
export function useOrganizationAccountSignOutState(
  organizationId: string,
): OrganizationAccountSignOutState {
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

  const state: PageCommandState = command.pending
    ? { kind: 'pending' }
    : command.error !== undefined
      ? {
          kind: 'failed',
          detail: requestErrorMessage(
            command.error,
            'The person could not be signed out. Try again.',
          ),
        }
      : done
        ? {
            kind: 'accepted',
            detail:
              done.count === 0
                ? `${done.name} was not signed in anywhere.`
                : `Signed ${done.name} out of ${done.count} ${done.count === 1 ? 'session' : 'sessions'}. They have been notified.`,
          }
        : { kind: 'idle' };

  return {
    target,
    command: state,
    start: (next) => {
      setDone(undefined);
      setTarget(next);
    },
    confirm: () => void confirm(),
    cancel: () => {
      if (!command.pending) setTarget(undefined);
    },
  };
}

/** The same command with its own dialog and outcome, for hand-assembled pages. */
export function useOrganizationAccountSignOut(organizationId: string): {
  start: (target: Target) => void;
  dialog: ReactNode;
  outcome: ReactNode;
} {
  const signOut = useOrganizationAccountSignOutState(organizationId);
  const { target, command } = signOut;
  const outcome =
    command.kind === 'failed' ? (
      <Notice tone="danger">{command.detail}</Notice>
    ) : command.kind === 'accepted' ? (
      <Notice tone="success">{command.detail}</Notice>
    ) : null;

  const dialog = (
    <ActionDialog
      open={target !== undefined}
      title={`Sign ${target?.name ?? 'this person'} out everywhere?`}
      description="Every device this person is signed in on is signed out now. Their account, roles and records are not changed, and they can sign in again."
      confirmLabel="Sign out everywhere"
      destructive
      pending={command.kind === 'pending'}
      pendingLabel="Signing out"
      onConfirm={signOut.confirm}
      onClose={signOut.cancel}
    />
  );

  return { start: signOut.start, dialog, outcome };
}
