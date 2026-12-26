import { Button, Field, Input, Notice, Stack } from '@becomuna/brentwood';
import { ReauthenticationDialog } from '@becomuna/brentwood/pages';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { ApiRequestError } from '../lib/api-error.js';
import { unwrap } from '../lib/api.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/** True when the server refused a sensitive change for want of a recent
 * confirmation. The server, not the browser, decides what is sensitive. */
export function needsConfirmation(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    error.body?.code === 'confirmation_required'
  );
}

function failure(cause: unknown) {
  return cause instanceof Error && cause.message
    ? cause.message
    : 'That did not confirm it is you. Try again.';
}

/**
 * Step-up confirmation for sensitive account changes. `confirmThen(command)`
 * runs the command at once when this sign-in was confirmed recently, and
 * otherwise asks for the password, or an emailed code for accounts without
 * one, first. A refusal that arrives anyway reopens the dialog.
 */
export function useIdentityConfirmation(): {
  confirmThen: (command: () => Promise<unknown>) => Promise<void>;
  dialog: ReactNode;
} {
  const { client } = useScopedSdk();
  const [open, setOpen] = useState(false);
  const [usePassword, setUsePassword] = useState(true);
  const [accessCode, setAccessCode] = useState('');
  const [challengeId, setChallengeId] = useState<string>();
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const queued = useRef<(() => Promise<unknown>) | undefined>(undefined);

  const reset = useCallback(() => {
    setAccessCode('');
    setChallengeId(undefined);
    setCode('');
    setError(undefined);
  }, []);

  const ask = useCallback(
    async (command: () => Promise<unknown>) => {
      queued.current = command;
      reset();
      try {
        const state = unwrap(
          await client.GET('/api/v1/auth/sessions/current/confirmation', {}),
        );
        setUsePassword(state.canConfirmWithPassword);
      } catch {
        setUsePassword(true);
      }
      setOpen(true);
    },
    [client, reset],
  );

  const confirmThen = useCallback(
    async (command: () => Promise<unknown>) => {
      const state = await client.GET(
        '/api/v1/auth/sessions/current/confirmation',
        {},
      );
      if (state.data?.confirmed) {
        try {
          await command();
          return;
        } catch (cause) {
          if (!needsConfirmation(cause)) throw cause;
        }
      }
      await ask(command);
    },
    [ask, client],
  );

  async function sendCode() {
    setPending(true);
    setError(undefined);
    try {
      const sent = unwrap(
        await client.POST(
          '/api/v1/auth/sessions/current/confirmation-codes',
          {},
        ),
      );
      setChallengeId(sent.challengeId);
    } catch (cause) {
      setError(failure(cause));
    } finally {
      setPending(false);
    }
  }

  async function confirm() {
    setPending(true);
    setError(undefined);
    try {
      const body = usePassword
        ? { accessCode }
        : challengeId
          ? { challengeId, code }
          : undefined;
      if (!body) return;
      unwrap(
        await client.POST('/api/v1/auth/sessions/current/confirmation', {
          body,
        }),
      );
      const command = queued.current;
      queued.current = undefined;
      setOpen(false);
      reset();
      await command?.();
    } catch (cause) {
      setError(failure(cause));
    } finally {
      setPending(false);
    }
  }

  const ready = usePassword
    ? accessCode.length >= 12
    : challengeId !== undefined && /^[0-9]{8}$/.test(code);

  const dialog = (
    <ReauthenticationDialog
      open={open}
      pending={pending}
      confirmDisabled={!ready}
      onContinue={() => void confirm()}
      onClose={() => {
        if (pending) return;
        queued.current = undefined;
        setOpen(false);
        reset();
      }}
    >
      <Stack>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        {usePassword ? (
          <Field label="Password" required>
            <Input
              type="password"
              autoComplete="current-password"
              minLength={12}
              maxLength={256}
              disabled={pending}
              value={accessCode}
              onChange={(event) => setAccessCode(event.target.value)}
            />
          </Field>
        ) : challengeId ? (
          <Field label="Code from your email" required>
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{8}"
              maxLength={8}
              disabled={pending}
              value={code}
              onChange={(event) => setCode(event.target.value.trim())}
            />
          </Field>
        ) : (
          <>
            <p>We will email you a code to confirm it is you.</p>
            <div>
              <Button
                type="button"
                variant="secondary"
                disabled={pending}
                onClick={() => void sendCode()}
              >
                Email me a code
              </Button>
            </div>
          </>
        )}
      </Stack>
    </ReauthenticationDialog>
  );

  return { confirmThen, dialog };
}
