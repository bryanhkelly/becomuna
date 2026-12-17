import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Idle warning for sessions opened on a managed device. Only such sessions
 * have an idle limit (`idleExpiresAt` is null otherwise). Before warning, the
 * deadline is read again: ordinary authenticated use records activity on the
 * server and may have moved it, in which case the warning is rescheduled
 * instead of shown. "Stay signed in" is an explicit activity record.
 *
 * Mounted in the product shell by `IdleSessionWarning`.
 */
export interface IdleState {
  idleExpiresAt: string | null;
}

export type IdlePlan =
  | { kind: 'none' }
  | { kind: 'waiting'; warnInMs: number }
  | { kind: 'warning'; remainingMs: number }
  | { kind: 'ended' };

export const defaultIdleWarningMs = 2 * 60_000;

/** Decide what the page should do now for a given idle deadline. */
export function planIdleWarning(
  idleExpiresAt: string | null,
  now: number,
  warnBeforeMs = defaultIdleWarningMs,
): IdlePlan {
  if (!idleExpiresAt) return { kind: 'none' };
  const deadline = Date.parse(idleExpiresAt);
  if (Number.isNaN(deadline)) return { kind: 'none' };
  const remainingMs = deadline - now;
  if (remainingMs <= 0) return { kind: 'ended' };
  if (remainingMs <= warnBeforeMs) return { kind: 'warning', remainingMs };
  return { kind: 'waiting', warnInMs: remainingMs - warnBeforeMs };
}

export interface IdleWarningOptions {
  /** Current-session idle state; reading it records no activity. */
  load: () => Promise<IdleState>;
  /** Explicit stay-signed-in action; records activity and returns the new state. */
  extend: () => Promise<IdleState>;
  /** The idle deadline passed and the server read did not move it. */
  onIdle?: () => void;
  /** Disabled while signed out. */
  enabled: boolean;
  warnBeforeMs?: number;
  now?: () => number;
}

export interface IdleWarning {
  /** Whole seconds left while the warning shows; undefined otherwise. */
  remainingSeconds: number | undefined;
  extending: boolean;
  stay: () => Promise<void>;
}

const maxTimerMs = 2_147_000_000;

export function useIdleWarning(options: IdleWarningOptions): IdleWarning {
  const { enabled, warnBeforeMs = defaultIdleWarningMs } = options;
  const latest = useRef(options);
  latest.current = options;
  const [state, setState] = useState<IdleState | undefined>();
  const [now, setNow] = useState(() => (options.now ?? Date.now)());
  const [extending, setExtending] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setState(await latest.current.load());
    } catch {
      // A failed read is not evidence of idleness; keep the last plan.
    }
    setNow((latest.current.now ?? Date.now)());
  }, []);

  useEffect(() => {
    if (!enabled) {
      setState(undefined);
      return;
    }
    void refresh();
  }, [enabled, refresh]);

  const plan = enabled
    ? planIdleWarning(state?.idleExpiresAt ?? null, now, warnBeforeMs)
    : ({ kind: 'none' } as const);
  const kind = plan.kind;
  const delayMs =
    plan.kind === 'waiting'
      ? Math.min(plan.warnInMs, maxTimerMs)
      : plan.kind === 'warning'
        ? Math.min(1_000, plan.remainingMs)
        : 0;

  useEffect(() => {
    if (kind === 'waiting') {
      // Re-read at the warning time: activity elsewhere may have moved it.
      const timer = window.setTimeout(() => void refresh(), delayMs);
      return () => window.clearTimeout(timer);
    }
    if (kind === 'warning') {
      const timer = window.setTimeout(
        () => setNow((latest.current.now ?? Date.now)()),
        delayMs,
      );
      return () => window.clearTimeout(timer);
    }
    if (kind === 'ended') {
      // Read again: a 401 here ends the session through the session-end
      // monitor with the server's reason; activity elsewhere moves the deadline.
      void refresh().then(() => latest.current.onIdle?.());
    }
    return undefined;
  }, [kind, delayMs, refresh]);

  const stay = useCallback(async () => {
    setExtending(true);
    try {
      setState(await latest.current.extend());
      setNow((latest.current.now ?? Date.now)());
    } finally {
      setExtending(false);
    }
  }, []);

  return {
    remainingSeconds:
      plan.kind === 'warning' ? Math.ceil(plan.remainingMs / 1_000) : undefined,
    extending,
    stay,
  };
}
