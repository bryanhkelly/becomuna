import { useEffect, useEffectEvent, useMemo } from 'react';
import { isTransientReadFailure } from './api-error.js';
import {
  createConversationReceiptDrain,
  type ConversationReadPlan,
} from './conversation-read-receipt.js';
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
  const lifecycle = useMemo(createConversationReceiptDrain, [
    epoch,
    scope,
    threadId,
  ]);
  const key = plan.ids.length || plan.clearMark ? JSON.stringify(plan) : '';
  const identity = JSON.stringify([epoch, scope, threadId]);
  const acknowledge = useEffectEvent(
    (expected: string, snapshot: ConversationReadPlan) => {
      if (expected !== identity)
        return Promise.reject(new Error('Conversation changed.'));
      return read(snapshot);
    },
  );
  const currentRefresh = useEffectEvent(() => refresh);
  useEffect(() => {
    if (!threadId || !key) return;
    const snapshot = JSON.parse(key) as ConversationReadPlan;
    let disposed = false;
    let accepted = false;
    let refused = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function run() {
      if (
        disposed ||
        lifecycle.paused ||
        accepted ||
        refused ||
        document.hidden ||
        !navigator.onLine
      )
        return;
      const remaining = lifecycle.outstanding(snapshot);
      if (remaining.ids.length === 0 && !remaining.clearMark) {
        accepted = true;
        return;
      }
      // The list outlives the conversation, so it is read again even when the
      // reader has already moved on.
      const reload = currentRefresh();
      lifecycle.start(run, async () => {
        if (timer !== undefined) clearTimeout(timer);
        try {
          await acknowledge(identity, remaining);
          lifecycle.accept(remaining);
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
        }
        if (accepted && !lifecycle.paused) {
          // A readback failure must never turn an accepted receipt into a retry.
          await Promise.resolve()
            .then(reload)
            .catch(() => undefined);
        }
      });
    }
    const detach = lifecycle.attach(run);
    run();
    document.addEventListener('visibilitychange', run);
    window.addEventListener('online', run);
    return () => {
      disposed = true;
      if (timer !== undefined) clearTimeout(timer);
      detach();
      document.removeEventListener('visibilitychange', run);
      window.removeEventListener('online', run);
    };
  }, [identity, key, lifecycle, threadId]);

  return {
    /** A manual unread command must follow, never race, automatic receipts. */
    pause: lifecycle.pause,
    resume: lifecycle.resume,
  };
}
