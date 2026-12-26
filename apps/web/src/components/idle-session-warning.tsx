import { ToastRegion, type ToastMessage } from '@becomuna/brentwood';
import { IdleTimeoutDialog } from '@becomuna/brentwood/pages';
import { useCallback, useState } from 'react';
import { unwrap } from '../lib/api.js';
import { useIdleWarning } from '../lib/idle-warning.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/** Warns before a managed-device session reaches its idle limit. Sessions
 * without an idle limit never show it. Reads use the shared, observed SDK
 * client, so a session the server already ended is handled by the session
 * provider with the server's reason. A failed "Stay signed in" is reported:
 * the countdown keeps running, so the person must know to save their work. */
export function IdleSessionWarning() {
  const { client, session, signOut } = useScopedSdk();
  const [toasts, setToasts] = useState<readonly ToastMessage[]>([]);
  const load = useCallback(
    async () =>
      unwrap(await client.GET('/api/v1/auth/sessions/current/idle', {})),
    [client],
  );
  const extend = useCallback(
    async () =>
      unwrap(await client.POST('/api/v1/auth/sessions/current/activity', {})),
    [client],
  );
  const warning = useIdleWarning({ load, extend, enabled: Boolean(session) });
  const stay = () => {
    setToasts([]);
    warning.stay().catch(() => {
      setToasts([
        {
          id: 'idle-extend-failed',
          title: 'You could not be kept signed in',
          description:
            'Save your work now. You will be signed out when the countdown ends unless trying again succeeds.',
          tone: 'danger',
        },
      ]);
    });
  };
  return (
    <>
      <IdleTimeoutDialog
        open={warning.remainingSeconds !== undefined}
        remainingSeconds={warning.remainingSeconds ?? 0}
        pending={warning.extending}
        onStaySignedIn={stay}
        onSignOut={() => void signOut()}
      />
      <ToastRegion
        toasts={toasts}
        onDismiss={(id) =>
          setToasts((current) => current.filter((toast) => toast.id !== id))
        }
        label="Session"
      />
    </>
  );
}
