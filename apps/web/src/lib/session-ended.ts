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

export const sessionEndedMessage =
  'Your session has ended. Sign in again to continue.';

export function createSessionEndMonitor(options: {
  /** Status of the canonical current-session read for this credential. */
  confirm: (credential: string) => Promise<number>;
  onEnded: (credential: string) => void;
}): SessionEndMonitor {
  let credential = '';
  const pending = new Map<string, Promise<void>>();

  function report(candidate: string) {
    if (!candidate || candidate !== credential || pending.has(candidate)) {
      return;
    }
    const check = options
      .confirm(candidate)
      .then((status) => {
        if (status === 401 && candidate === credential) {
          options.onEnded(candidate);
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

/** Fetch used by bearer-authenticated SDK clients. */
export const observedFetch: typeof globalThis.fetch = (input, init) => {
  const request = new Request(input, init);
  return globalThis.fetch(request).then((response) => {
    active?.observe(request, response);
    return response;
  });
};
