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
