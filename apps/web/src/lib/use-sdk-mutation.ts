import { useEffect, useRef, useState } from 'react';
import { useQueryEpoch } from './query.js';

interface MutationOptions<TResult> {
  onAccepted?: ((result: TResult) => void | Promise<void>) | undefined;
  refresh?: readonly (() => Promise<void>)[];
}

interface Attempt {
  epoch: number;
  active: boolean;
  busy: boolean;
  key: string;
}

function createAttempt(epoch: number): Attempt {
  return { epoch, active: true, busy: false, key: crypto.randomUUID() };
}

/** One logical draft retains its command key until acceptance or explicit edit.
 * A failed readback must never turn an accepted write into a failed command.
 */
export function useSdkMutation<TResult>() {
  const epoch = useQueryEpoch();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>();
  const [refreshError, setRefreshError] = useState<unknown>();
  const [result, setResult] = useState<TResult>();
  const current = useRef<Attempt | null>(null);
  if (current.current?.epoch !== epoch) current.current = createAttempt(epoch);

  useEffect(() => {
    const attempt = current.current;
    if (!attempt) return;
    attempt.active = true;
    setPending(false);
    setError(undefined);
    setRefreshError(undefined);
    setResult(undefined);
    return () => { attempt.active = false; };
  }, [epoch]);

  function reset() {
    const attempt = current.current;
    if (!attempt || attempt.busy || !attempt.active) return;
    attempt.key = crypto.randomUUID();
    setError(undefined);
    setRefreshError(undefined);
    setResult(undefined);
  }

  async function execute(
    command: (idempotencyKey: string) => Promise<TResult>,
    options: MutationOptions<TResult> = {},
  ): Promise<TResult | undefined> {
    const attempt = current.current;
    if (!attempt || attempt.epoch !== epoch || attempt.busy || !attempt.active) return undefined;
    attempt.busy = true;
    setPending(true);
    setError(undefined);
    setRefreshError(undefined);
    setResult(undefined);
    const isCurrent = () => attempt.active && current.current === attempt;
    try {
      let accepted: TResult;
      try {
        accepted = await command(attempt.key);
      } catch (cause) {
        if (isCurrent()) setError(cause);
        return undefined;
      }
      if (!isCurrent()) return undefined;
      // Preserve the retry key on errors, rotate only after acceptance.
      attempt.key = crypto.randomUUID();
      setResult(accepted);
      try {
        await options.onAccepted?.(accepted);
        if (isCurrent()) await Promise.all((options.refresh ?? []).map((refresh) => refresh()));
      } catch (cause) {
        if (isCurrent()) setRefreshError(cause);
      }
      return accepted;
    } finally {
      attempt.busy = false;
      if (isCurrent()) setPending(false);
    }
  }

  return { pending, error, refreshError, result, reset, execute };
}
