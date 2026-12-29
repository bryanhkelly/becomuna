import { useEffect, useEffectEvent, useMemo } from 'react';
import { isTransientReadFailure } from './api-error.js';
import type { ConversationReadPlan } from './conversation-read-receipt.js';
import { useQueryEpoch } from './query.js';

/** Scope read acknowledgments to an open conversation and authenticated epoch.
 * Closing or changing scope stops retries; accepted server writes are not undone.
 */
export function useConversationReadReceipt(
  scope: string,
  threadId: string,
  plan: ConversationReadPlan,
  read: (plan: ConversationReadPlan) => Promise<void>,
  refresh: () => Promise<void>,
) {
  const epoch = useQueryEpoch();
  const lifecycle = useMemo(
    () => ({
      paused: false,
      pending: new Set<Promise<void>>(),
      run: undefined as (() => void) | undefined,
    }),
    [epoch, scope, threadId],
  );
  const key = plan.ids.length || plan.clearMark ? JSON.stringify(plan) : '';
  const identity = JSON.stringify([epoch, scope, threadId]);
  const acknowledge = useEffectEvent(
    (expected: string, snapshot: ConversationReadPlan) => {
      if (expected !== identity)
        return Promise.reject(new Error('Conversation changed.'));
      return read(snapshot);
    },
  );
  const reload = useEffectEvent((expected: string) =>
    expected === identity ? refresh() : Promise.resolve(),
  );
  useEffect(() => {
    if (!threadId || !key) return;
    const snapshot = JSON.parse(key) as ConversationReadPlan;
    let disposed = false;
    let accepted = false;
    let refused = false;
    let attempts = 0;
    let pending = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function run() {
      if (
        disposed ||
        lifecycle.paused ||
        pending ||
        accepted ||
        refused ||
        document.hidden ||
        !navigator.onLine
      )
        return;
      if (timer !== undefined) clearTimeout(timer);
      pending = true;
      const work = (async () => {
        try {
          await acknowledge(identity, snapshot);
          accepted = true;
        } catch (cause) {
          attempts += 1;
          if (
            !(cause instanceof TypeError || isTransientReadFailure(cause)) ||
            attempts >= 3
          ) {
            refused = true;
          } else if (!disposed && !lifecycle.paused) {
            timer = setTimeout(run, 1000 * 2 ** (attempts - 1));
          }
        } finally {
          pending = false;
        }
        if (accepted && !disposed && !lifecycle.paused) {
          // A readback failure must never turn an accepted receipt into a retry.
          await Promise.resolve()
            .then(() => reload(identity))
            .catch(() => undefined);
        }
      })();
      lifecycle.pending.add(work);
      void work.finally(() => lifecycle.pending.delete(work));
    }
    lifecycle.run = run;
    run();
    document.addEventListener('visibilitychange', run);
    window.addEventListener('online', run);
    return () => {
      disposed = true;
      if (timer !== undefined) clearTimeout(timer);
      if (lifecycle.run === run) lifecycle.run = undefined;
      document.removeEventListener('visibilitychange', run);
      window.removeEventListener('online', run);
    };
  }, [identity, key, lifecycle, threadId]);

  return {
    /** A manual unread command must follow, never race, automatic receipts. */
    pause: async () => {
      lifecycle.paused = true;
      await Promise.all(lifecycle.pending);
    },
    resume: () => {
      lifecycle.paused = false;
      lifecycle.run?.();
    },
  };
}
