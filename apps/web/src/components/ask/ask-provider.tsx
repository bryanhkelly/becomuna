import { useRef, useState, type ReactNode } from 'react';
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
  useAskCurrent,
  useAskStatus,
} from '../../lib/ask-resources.js';
import { viewerTimeZone } from '../../lib/format.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../../lib/use-sdk-mutation.js';
import { useVisibleRefresh } from '../../lib/use-visible-refresh.js';

/** How often what is being done for a question is read. */
const progressCheckMs = 1_000;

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
  const [sent, setSent] = useState<Omit<AskPending, 'problem' | 'turn'>>();
  const [attempt, setAttempt] = useState(0);
  const finish = useRef<(turn: AskTurn) => void>(undefined);
  const stopping = useSdkMutation<AskTurn>('ask-stop');
  const { error, pending: busy } = sending;
  const current = useAskCurrent(busy ? attempt : 0);
  useVisibleRefresh(busy, current.refetch, progressCheckMs);
  const turn = (busy && current.data?.turn) || undefined;
  const refused = isDefiniteRefusal(error);
  const problem =
    error == null
      ? undefined
      : error instanceof ApiRequestError && error.body
        ? requestErrorMessage(error)
        : 'The connection was lost before the answer arrived. Asking again will not ask twice.';

  function send(question: string, into: string) {
    setSent({ question, conversationId: into || null });
    setAttempt((earlier) => earlier + 1);
    stopping.reset();
    // A stopped question ends here at once, without waiting for the provider.
    const stopped = new Promise<AskTurn>((resolve) => {
      finish.current = resolve;
    });
    void sending
      .execute(
        async (idempotencyKey) => {
          try {
            const answered = client
              .POST('/api/v1/me/ask/questions', {
                body: {
                  question,
                  timeZone: viewerTimeZone(),
                  idempotencyKey,
                  ...(into ? { conversationId: into } : {}),
                },
              })
              .then(unwrap);
            return await Promise.race([answered, stopped]);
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
  function stop(turnId: string) {
    void stopping.execute(
      async () =>
        unwrap(
          await client.POST('/api/v1/me/ask/turns/{turnId}/stop', {
            params: { path: { turnId } },
          }),
        ),
      {
        intent: turnId,
        onAccepted: async (settled) => {
          if (turn?.turnId === turnId) finish.current?.(settled);
          else await Promise.all(refreshAskConversations(scopeKey));
        },
      },
    );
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
        ? { ...sent, problem: busy ? undefined : problem, turn }
        : undefined,
    refusal: refused
      ? requestErrorMessage(error, 'Your question was not sent. Try again.')
      : undefined,
    ask: (question) => {
      setDraft('');
      send(question, conversationId);
    },
    stop,
    stopping: stopping.pending,
    stopProblem:
      stopping.error == null
        ? undefined
        : requestErrorMessage(
            stopping.error,
            'The answer was not stopped. Try again.',
          ),
    resend: () => {
      if (sent) send(sent.question, sent.conversationId ?? '');
    },
  };
  return <AskContext.Provider value={value}>{children}</AskContext.Provider>;
}
