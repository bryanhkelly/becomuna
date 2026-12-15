export interface QueryState<T> {
  key: string;
  data: T | undefined;
  error: unknown;
  loading: boolean;
}

export function queryStateForKey<T>(
  key: string,
  current?: QueryState<T>,
): QueryState<T> {
  if (current?.key === key) return current;
  return { key, data: undefined, error: undefined, loading: true };
}

/** Wait for the requested refresh (or a newer one), including a failed read.
 * Cancellation settles callers without publishing results across scopes.
 */
export function createQueryRefreshQueue() {
  let generation = 0;
  const pending = new Map<
    number,
    { resolve: () => void; reject: (error: unknown) => void }
  >();
  return {
    request() {
      const id = ++generation;
      const done = new Promise<void>((resolve, reject) =>
        pending.set(id, { resolve, reject }),
      );
      // UI retry handlers may intentionally ignore the result. Awaiting callers
      // still receive the rejection and can distinguish failed readback.
      void done.catch(() => undefined);
      return { id, done };
    },
    settle(id: number, failure?: { error: unknown }) {
      for (const [generationId, waiter] of pending) {
        if (generationId <= id) {
          pending.delete(generationId);
          if (failure) waiter.reject(failure.error);
          else waiter.resolve();
        }
      }
    },
    cancel() {
      for (const waiter of pending.values()) waiter.resolve();
      pending.clear();
    },
  };
}

/** Mutable identity of one logical command; platform owns cancellation and UI. */
export interface CommandAttempt {
  key: string;
  intent?: string | undefined;
}

export function createCommandAttempt(newKey: () => string): CommandAttempt {
  return { key: newKey() };
}

export function setCommandIntent(
  attempt: CommandAttempt,
  intent: string | undefined,
  newKey: () => string,
): void {
  if (intent !== undefined && attempt.intent !== intent) {
    attempt.key = newKey();
    attempt.intent = intent;
  }
}

/** Acceptance ends this retry identity, even when the later readback fails. */
export function acceptCommandAttempt(
  attempt: CommandAttempt,
  newKey: () => string,
): void {
  attempt.key = newKey();
}

/** Explicitly editing or resetting a draft ends the previous logical command. */
export function resetCommandAttempt(
  attempt: CommandAttempt,
  newKey: () => string,
): void {
  acceptCommandAttempt(attempt, newKey);
  attempt.intent = undefined;
}
