import { useEffect, useRef, useState } from 'react';
import {
  acceptCommandAttempt,
  createCommandAttempt,
  resetCommandAttempt,
  setCommandIntent,
  type CommandAttempt,
} from '@becomuna/sdk';
import { isQueryEpochCurrent, useQueryEpoch } from './query.js';

export interface MutationOptions<TResult> {
  onAccepted?: ((result: TResult) => void | Promise<void>) | undefined;
  refresh?: readonly (() => Promise<void>)[];
  /** Identity of the exact command payload, not a generated entity ID. */
  intent?: string;
}

interface Attempt extends CommandAttempt {
  epoch: number;
  active: boolean;
  busy: boolean;
}

interface MutationState<TResult> {
  epoch: number;
  pending: boolean;
  accepted: boolean;
  error: unknown;
  refreshError: unknown;
  result: TResult | undefined;
}

function emptyState<TResult>(epoch: number): MutationState<TResult> {
  return {
    epoch,
    pending: false,
    accepted: false,
    error: undefined,
    refreshError: undefined,
    result: undefined,
  };
}

const newKey = () => crypto.randomUUID();

function createAttempt(epoch: number): Attempt {
  return { epoch, active: true, busy: false, ...createCommandAttempt(newKey) };
}

/** One logical draft retains its key until acceptance or explicit edit.
 * A failed readback must never turn an accepted write into a failed command.
 * Abort scope publication, not server writes, whose outcome may be ambiguous.
 */
export function useSdkMutation<TResult>() {
  const epoch = useQueryEpoch();
  const [state, setState] = useState<MutationState<TResult>>(() =>
    emptyState(epoch),
  );
  const current = useRef<Attempt | null>(null);
  if (current.current?.epoch !== epoch) current.current = createAttempt(epoch);

  useEffect(() => {
    const attempt = current.current;
    if (!attempt) return;
    attempt.active = true;
    return () => {
      attempt.active = false;
    };
  }, [epoch]);

  function isCurrent(attempt: Attempt) {
    return (
      attempt.active &&
      current.current === attempt &&
      isQueryEpochCurrent(attempt.epoch)
    );
  }

  function reset() {
    const attempt = current.current;
    if (
      !attempt ||
      attempt.busy ||
      attempt.epoch !== epoch ||
      !isCurrent(attempt)
    )
      return;
    resetCommandAttempt(attempt, newKey);
    setState(emptyState(epoch));
  }

  async function execute(
    command: (idempotencyKey: string) => Promise<TResult>,
    options: MutationOptions<TResult> = {},
  ): Promise<TResult | undefined> {
    const attempt = current.current;
    if (
      !attempt ||
      attempt.epoch !== epoch ||
      attempt.busy ||
      !isCurrent(attempt)
    )
      return undefined;
    setCommandIntent(attempt, options.intent, newKey);
    attempt.busy = true;
    setState({ ...emptyState<TResult>(epoch), pending: true });
    try {
      let accepted: TResult;
      try {
        accepted = await command(attempt.key);
      } catch (cause) {
        if (isCurrent(attempt))
          setState({ ...emptyState<TResult>(epoch), error: cause });
        return undefined;
      }
      if (!isCurrent(attempt)) return undefined;
      acceptCommandAttempt(attempt, newKey);
      setState({
        ...emptyState<TResult>(epoch),
        pending: true,
        accepted: true,
        result: accepted,
      });
      let readbackFailure: unknown;
      try {
        await options.onAccepted?.(accepted);
      } catch (cause) {
        readbackFailure = cause ?? new Error('Accepted callback failed.');
      }
      if (isCurrent(attempt)) {
        const outcomes = await Promise.allSettled(
          (options.refresh ?? []).map((refresh) =>
            Promise.resolve().then(refresh),
          ),
        );
        const rejected = outcomes.find(
          (outcome) => outcome.status === 'rejected',
        );
        if (rejected?.status === 'rejected')
          readbackFailure ??= rejected.reason ?? new Error('Readback failed.');
        if (isCurrent(attempt) && readbackFailure !== undefined)
          setState((previous) => ({
            ...previous,
            refreshError: readbackFailure,
          }));
      }
      return isCurrent(attempt) ? accepted : undefined;
    } finally {
      attempt.busy = false;
      if (isCurrent(attempt))
        setState((previous) => ({ ...previous, pending: false }));
    }
  }

  const visible = state.epoch === epoch ? state : emptyState<TResult>(epoch);
  return {
    pending: visible.pending,
    accepted: visible.accepted,
    error: visible.error,
    refreshError: visible.refreshError,
    result: visible.result,
    reset,
    execute,
  };
}
