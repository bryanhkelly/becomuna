import { Button, Inline, Notice, Panel, Stack } from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { invalidateSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useIdentityConfirmation } from './identity-confirmation.js';

function failure(cause: unknown) {
  return cause instanceof Error && cause.message
    ? cause.message
    : 'The sign-in could not be reported. Try again.';
}

/** Outcome text for a reported sign-in. */
export function reportedSignInOutcome(revokedCount: number): string {
  return revokedCount === 0
    ? 'That sign-in had already ended. Its device is forgotten, so a new sign-in from it will alert you.'
    : `Signed out ${revokedCount} ${revokedCount === 1 ? 'session' : 'sessions'} on that device and forgot it.`;
}

/**
 * Opened from a new sign-in alert. "This wasn't me" signs that sign-in and
 * its device out and forgets the device, after confirming it is this person.
 */
export function UnrecognizedSignInReview({
  sessionId,
  onDone,
}: {
  sessionId: string;
  onDone: () => void;
}) {
  const { client, scopeKey } = useScopedSdk();
  const report = useSdkMutation<{ revokedCount: number }>();
  const { confirmThen, dialog } = useIdentityConfirmation();
  const [outcome, setOutcome] = useState<string>();
  const [confirmFailure, setFailure] = useState<unknown>();
  const refresh = [
    () => invalidateSdkQuery(`${scopeKey}:account-devices`),
    () => invalidateSdkQuery(`${scopeKey}:account-sessions`),
  ];

  async function reportSignIn() {
    setFailure(undefined);
    await confirmThen(async () => {
      const accepted = await report.execute(
        async () =>
          unwrap(
            await client.POST(
              '/api/v1/auth/sessions/{sessionId}/report-unrecognized',
              { params: { path: { sessionId } } },
            ),
          ),
        { intent: `report-sign-in:${sessionId}`, refresh },
      );
      if (accepted) setOutcome(reportedSignInOutcome(accepted.revokedCount));
    });
  }

  const error = report.error ?? confirmFailure;
  return (
    <Panel
      title="Was this you?"
      description="You were alerted to a sign-in from a new device. If you do not recognize it, sign it out now."
    >
      <Stack>
        {outcome ? (
          <Stack>
            <Notice tone="success">{outcome}</Notice>
            <p>
              Reset your password next, from Forgot password on the sign-in
              page, so whoever signed in cannot sign in again.
            </p>
            <Inline>
              <Button type="button" variant="secondary" onClick={onDone}>
                Done
              </Button>
            </Inline>
          </Stack>
        ) : (
          <>
            {error !== undefined ? (
              <Notice tone="danger">{failure(error)}</Notice>
            ) : null}
            <Inline>
              <Button
                type="button"
                disabled={report.pending}
                onClick={() => void reportSignIn().catch(setFailure)}
              >
                This wasn't me
              </Button>
              <Button type="button" variant="secondary" onClick={onDone}>
                It was me
              </Button>
            </Inline>
          </>
        )}
      </Stack>
      {dialog}
    </Panel>
  );
}
