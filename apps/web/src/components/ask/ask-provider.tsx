import { useState, type ReactNode } from 'react';
import { unwrap } from '../../lib/api.js';
import {
  ApiRequestError,
  isDefiniteRefusal,
  requestErrorMessage,
} from '../../lib/api-error.js';
import type { AskTurn } from '../../lib/ask.js';
import {
  AskContext,
  type AskPending,
  type AskState,
} from '../../lib/ask-context.js';
import {
  refreshAskConversations,
  useAskStatus,
} from '../../lib/ask-resources.js';
import { viewerTimeZone } from '../../lib/format.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../../lib/use-sdk-mutation.js';

/**
 * Holds the open conversation, so moving between pages, or between the side
 * panel and /ask, neither loses it nor stops a question being answered.
 */
export function AskProvider({ children }: { children: ReactNode }) {
  const { client, scopeKey } = useScopedSdk();
  const status = useAskStatus();
  const sending = useSdkMutation<AskTurn>('ask-question');
  const [open, setOpen] = useState(false);
  const [conversationId, setConversationId] = useState('');
  const [draft, setDraft] = useState('');
  const [sent, setSent] = useState<Omit<AskPending, 'problem'>>();
  const { error, pending: busy } = sending;
  const refused = isDefiniteRefusal(error);
  const problem =
    error == null
      ? undefined
      : error instanceof ApiRequestError && error.body
        ? requestErrorMessage(error)
        : 'The connection was lost before the answer arrived. Asking again will not ask twice.';

  function send(question: string, into: string) {
    setSent({ question, conversationId: into || null });
    void sending
      .execute(
        async (idempotencyKey) => {
          try {
            return unwrap(
              await client.POST('/api/v1/me/ask/questions', {
                body: {
                  question,
                  timeZone: viewerTimeZone(),
                  idempotencyKey,
                  ...(into ? { conversationId: into } : {}),
                },
              }),
            );
          } catch (cause) {
            // Nothing was stored, so the question goes back to be changed.
            if (isDefiniteRefusal(cause))
              setDraft((current) => current || question);
            throw cause;
          }
        },
        {
          intent: JSON.stringify([into, question]),
          onAccepted: async (turn) => {
            // Someone who opened another conversation meanwhile stays there.
            setConversationId((current) =>
              current === into ? turn.conversationId : current,
            );
            await Promise.all(refreshAskConversations(scopeKey));
          },
        },
      )
      .then((turn) => {
        if (turn) setSent(undefined);
      });
  }
  const value: AskState = {
    offered: status.data !== undefined && status.data.access !== 'minor',
    open,
    setOpen,
    conversationId,
    choose: setConversationId,
    draft,
    setDraft,
    pending:
      sent && !refused
        ? { ...sent, problem: busy ? undefined : problem }
        : undefined,
    refusal: refused
      ? requestErrorMessage(error, 'Your question was not sent. Try again.')
      : undefined,
    ask: (question) => {
      setDraft('');
      send(question, conversationId);
    },
    resend: () => {
      if (sent) send(sent.question, sent.conversationId ?? '');
    },
  };
  return <AskContext.Provider value={value}>{children}</AskContext.Provider>;
}
