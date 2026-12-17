import { IdleTimeoutDialog } from '@becomuna/brentwood';
import { useCallback } from 'react';
import { unwrap } from '../lib/api.js';
import { useIdleWarning } from '../lib/idle-warning.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/** Warns before a managed-device session reaches its idle limit. Sessions
 * without an idle limit never show it. Reads use the shared, observed SDK
 * client, so a session the server already ended is handled by the session
 * provider with the server's reason. */
export function IdleSessionWarning() {
  const { client, session, signOut } = useScopedSdk();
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
  return (
    <IdleTimeoutDialog
      open={warning.remainingSeconds !== undefined}
      remainingSeconds={warning.remainingSeconds ?? 0}
      pending={warning.extending}
      onStaySignedIn={() => void warning.stay().catch(() => undefined)}
      onSignOut={() => void signOut()}
    />
  );
}
