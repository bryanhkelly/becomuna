/** One receipt covers only messages actually delivered to the reader. */
export interface ConversationReadMessage {
  messageId: string;
  unread: boolean;
  isOwn: boolean;
  hidden: boolean;
}

export interface ConversationReadPlan {
  ids: readonly string[];
  clearMark: boolean;
}

export function conversationReadPlan(
  messages: readonly ConversationReadMessage[],
  markedUnread: boolean,
): ConversationReadPlan {
  return {
    ids: [
      ...new Set(
        messages
          .filter(
            (message) => message.unread && !message.isOwn && !message.hidden,
          )
          .map((message) => message.messageId),
      ),
    ].sort(),
    clearMark: markedUnread,
  };
}

/** Bound concurrency and wait for every in-flight command before returning.
 * A retry may resend successful receipts; the server's receipt is idempotent.
 */
export async function acknowledgeConversation(
  plan: ConversationReadPlan,
  read: (id: string) => Promise<unknown>,
  clearMark: () => Promise<unknown>,
): Promise<void> {
  for (let index = 0; index < plan.ids.length; index += 4) {
    const outcomes = await Promise.allSettled(
      plan.ids
        .slice(index, index + 4)
        .map((id) => Promise.resolve().then(() => read(id))),
    );
    const failed = outcomes.find((outcome) => outcome.status === 'rejected');
    if (failed) throw failed.reason;
  }
  if (plan.clearMark) await clearMark();
}

/** A single open, authenticated conversation owns one receipt drain. A newer
 * delivered window waits for the previous batch, and completed receipts need
 * not be sent again when a stale readback still lists them as unread.
 */
export function createConversationReceiptDrain() {
  const accepted = new Set<string>();
  let current: (() => void) | undefined;
  let pending: Promise<void> | undefined;
  let paused = false;

  function attach(run: () => void) {
    current = run;
    return () => {
      if (current === run) current = undefined;
    };
  }

  function outstanding(plan: ConversationReadPlan): ConversationReadPlan {
    return {
      ids: plan.ids.filter((id) => !accepted.has(id)),
      clearMark: plan.clearMark,
    };
  }

  function accept(plan: ConversationReadPlan) {
    for (const id of plan.ids) accepted.add(id);
  }

  function start(run: () => void, work: () => Promise<void>): boolean {
    if (paused || pending || current !== run) return false;
    // Publish pending before the asynchronous command begins. A manual unread
    // action therefore waits even if it arrives in the same turn.
    const finish = () => {
      pending = undefined;
      // The original effect owns its backoff. Only wake a different window
      // that was installed while the original request was in flight.
      if (!paused && current !== run) current?.();
    };
    pending = Promise.resolve().then(work).then(finish, finish);
    return true;
  }

  return {
    attach,
    outstanding,
    accept,
    start,
    get paused() {
      return paused;
    },
    pause: async () => {
      paused = true;
      await pending;
    },
    resume: () => {
      paused = false;
      current?.();
    },
  };
}
