import { useEffect, useRef, useState } from 'react';
import {
  acceptCommandAttempt,
  createCommandAttempt,
  resetCommandAttempt,
  setCommandIntent,
  type CommandAttempt,
} from '@becomuna/sdk';
import {
  isQueryEpochCurrent,
  refreshSdkResources,
  useQueryEpoch,
} from './query.js';
import { workItemsResource } from './work-items-resource.js';

export interface MutationOptions<TResult> {
  onAccepted?: ((result: TResult) => void | Promise<void>) | undefined;
  refresh?: readonly (() => Promise<void>)[];
  /** Identity of the exact command payload, not a generated entity ID. */
  intent?: string;
}

interface Attempt extends CommandAttempt {
  epoch: number;
  scope: string;
  activation: symbol;
  active: boolean;
  busy: boolean;
}

interface MutationState<TResult> {
  activation: symbol;
  pending: boolean;
  accepted: boolean;
  error: unknown;
  refreshError: unknown;
  result: TResult | undefined;
}

function emptyState<TResult>(activation: symbol): MutationState<TResult> {
  return {
    activation,
    pending: false,
    accepted: false,
    error: undefined,
    refreshError: undefined,
    result: undefined,
  };
}

const newKey = () => crypto.randomUUID();

function createAttempt(epoch: number, scope: string): Attempt {
  return {
    epoch,
    scope,
    activation: Symbol('command-activation'),
    active: true,
    busy: false,
    ...createCommandAttempt(newKey),
  };
}

/** One logical draft retains its key until acceptance or explicit edit.
 * A failed readback must never turn an accepted write into a failed command.
 * Abort scope publication, not server writes, whose outcome may be ambiguous.
 */
export function useSdkMutation<TResult>(scope = '') {
  const epoch = useQueryEpoch();
  const current = useRef<Attempt | null>(null);
  // Retry identities remain device-local for the lifetime of this form and
  // never cross an authenticated query epoch. Revisiting an unresolved draft
  // can replay its exact command instead of silently generating a new key.
  const attempts = useRef({ epoch, byScope: new Map<string, Attempt>() });
  if (attempts.current.epoch !== epoch)
    attempts.current = { epoch, byScope: new Map() };
  if (current.current?.epoch !== epoch || current.current.scope !== scope) {
    const attempt =
      attempts.current.byScope.get(scope) ?? createAttempt(epoch, scope);
    attempt.activation = Symbol('command-activation');
    attempts.current.byScope.set(scope, attempt);
    current.current = attempt;
  }
  const activation = current.current.activation;
  const [state, setState] = useState<MutationState<TResult>>(() =>
    emptyState(activation),
  );

  useEffect(() => {
    const attempt = current.current;
    if (!attempt) return;
    attempt.active = true;
    return () => {
      attempt.active = false;
    };
  }, [activation]);

  function isCurrent(attempt: Attempt) {
    return (
      attempt.active &&
      current.current === attempt &&
      attempt.activation === activation &&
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
    attempts.current.byScope.delete(scope);
    setState(emptyState(activation));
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
    attempts.current.byScope.set(scope, attempt);
    setCommandIntent(attempt, options.intent, newKey);
    attempt.busy = true;
    setState({ ...emptyState<TResult>(activation), pending: true });
    try {
      let accepted: TResult;
      try {
        accepted = await command(attempt.key);
      } catch (cause) {
        if (isCurrent(attempt))
          setState({ ...emptyState<TResult>(activation), error: cause });
        return undefined;
      }
      // Any accepted command can finish waiting work. A failed refresh shows
      // on the list itself, never as a failure of the command.
      if (isQueryEpochCurrent(attempt.epoch))
        void refreshSdkResources(workItemsResource);
      const refreshAll = () =>
        Promise.allSettled(
          (options.refresh ?? []).map((refresh) =>
            Promise.resolve().then(refresh),
          ),
        );
      if (!isCurrent(attempt)) {
        // The person moved on before the write was accepted. Its feedback is
        // for the view they left, but the lists it changed are still on screen.
        if (isQueryEpochCurrent(attempt.epoch)) void refreshAll();
        return undefined;
      }
      acceptCommandAttempt(attempt, newKey);
      attempt.intent = undefined;
      attempts.current.byScope.delete(scope);
      setState({
        ...emptyState<TResult>(activation),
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
        const outcomes = await refreshAll();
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
      } else if (isQueryEpochCurrent(attempt.epoch)) {
        void refreshAll();
      }
      return isCurrent(attempt) ? accepted : undefined;
    } finally {
      attempt.busy = false;
      if (isCurrent(attempt))
        setState((previous) => ({ ...previous, pending: false }));
      else if (
        current.current === attempt &&
        attempt.active &&
        isQueryEpochCurrent(attempt.epoch)
      )
        // The user returned to the same target while its earlier attempt was
        // settling. Allow a same-key retry, never its detached callback.
        setState(emptyState(attempt.activation));
    }
  }

  const visible =
    state.activation === activation ? state : emptyState<TResult>(activation);
  return {
    pending: visible.pending || current.current.busy,
    accepted: visible.accepted,
    error: visible.error,
    refreshError: visible.refreshError,
    result: visible.result,
    reset,
    execute,
  };
}
