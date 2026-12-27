/**
 * Detects that the signed-in session ended on the server (revoked from
 * another device, expired, idle limit, device or grant no longer valid) while
 * this page still holds its credential.
 *
 * A 401 alone is not proof: sign-in, code and preview-token operations also
 * answer 401 for a rejected proof. So any 401 to a request that carried the
 * current bearer credential triggers one confirming read of the current
 * session, and only a 401 from that read ends the session here. Concurrent
 * reports for the same credential share one confirmation.
 */
export interface SessionEndMonitor {
  /** Inspect a completed request; never throws and never delays the caller. */
  observe(request: Request, response: Response): void;
  /** The credential the page currently holds, or empty when signed out. */
  setCredential(credential: string): void;
}

/** Why the server stopped accepting the credential, from `x-becomuna-session-state`. */
export type SessionEndReason = 'revoked' | 'expired' | 'idle' | 'ended';

export const sessionStateHeader = 'x-becomuna-session-state';

export const sessionEndedMessage =
  'Your session has ended. Sign in again to continue.';

const sessionEndMessages: Record<SessionEndReason, string> = {
  ended: sessionEndedMessage,
  expired: 'Your session expired. Sign in again to continue.',
  revoked:
    'This session was signed out from another device. Sign in again to continue.',
  idle: 'You were signed out after a period of inactivity on this device. Sign in again to continue.',
};

export function sessionEndMessage(reason: SessionEndReason): string {
  return sessionEndMessages[reason];
}

/** Read the end reason the API attached to a 401; unknown values mean `ended`. */
export function sessionEndReason(response: Response): SessionEndReason {
  const value = response.headers.get(sessionStateHeader);
  return value === 'revoked' || value === 'expired' || value === 'idle'
    ? value
    : 'ended';
}

/**
 * Whether the server refused a saved session, given the status of the read
 * that restores it. No answer, a server error or a rate limit says nothing
 * about the session, so the saved sign-in stays and the person can retry.
 */
export function sessionRefused(status: number | undefined): boolean {
  return (
    status !== undefined &&
    status >= 400 &&
    status < 500 &&
    status !== 408 &&
    status !== 429
  );
}

export interface SessionConfirmation {
  status: number;
  reason?: SessionEndReason;
}

export function createSessionEndMonitor(options: {
  /** Outcome of the canonical current-session read for this credential. */
  confirm: (credential: string) => Promise<number | SessionConfirmation>;
  onEnded: (credential: string, reason: SessionEndReason) => void;
}): SessionEndMonitor {
  let credential = '';
  const pending = new Map<string, Promise<void>>();

  function report(candidate: string) {
    if (!candidate || candidate !== credential || pending.has(candidate)) {
      return;
    }
    const check = options
      .confirm(candidate)
      .then((outcome) => {
        const { status, reason = 'ended' } =
          typeof outcome === 'number' ? { status: outcome } : outcome;
        if (status === 401 && candidate === credential) {
          options.onEnded(candidate, reason);
        }
      })
      // A network failure is not evidence the session ended.
      .catch(() => undefined)
      .finally(() => pending.delete(candidate));
    pending.set(candidate, check);
  }

  return {
    observe(request, response) {
      if (response.status !== 401) return;
      const header = request.headers.get('Authorization') ?? '';
      if (!header.startsWith('Bearer ')) return;
      report(header.slice('Bearer '.length));
    },
    setCredential(next) {
      credential = next;
    },
  };
}

let active: SessionEndMonitor | undefined;

/** The session provider installs one monitor for the page. */
export function installSessionEndMonitor(monitor: SessionEndMonitor) {
  active = monitor;
  return () => {
    if (active === monitor) active = undefined;
  };
}

/** Response observer for bearer-authenticated SDK clients. */
export function observeSessionResponse(request: Request, response: Response) {
  active?.observe(request, response);
}
