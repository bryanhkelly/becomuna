import { Typography } from '@becomuna/brentwood';
import type { AssistantWorkspacePageProps } from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { unwrap } from '../../lib/api.js';
import { requestErrorMessage } from '../../lib/api-error.js';
import {
  askBlocks,
  askCopyText,
  askEvidence,
  askLimits,
  askRatingReasons,
  askStageLabel,
  type AskTurn,
} from '../../lib/ask.js';
import { useAsk } from '../../lib/ask-context.js';
import {
  refreshAskConversation,
  refreshAskList,
  useAskConversation,
  useAskConversations,
  useAskStatus,
} from '../../lib/ask-resources.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../../lib/use-sdk-mutation.js';
import { useVisibleRefresh } from '../../lib/use-visible-refresh.js';
import {
  appointmentChoices,
  offeredChange,
} from '../../lib/ask-appointments.js';
import { AppointmentAction } from './appointment-action.js';
import { AppointmentChoices } from './appointment-choices.js';
import { AppointmentOffer } from './appointment-offer.js';

type Conversation = Extract<
  AssistantWorkspacePageProps,
  { conversation: unknown }
>['conversation'];
type Message = Conversation['messages'][number];

const longestQuestion = 2000;
const suggestions = [
  'What needs my attention?',
  'What is on my calendar this week?',
  'How are my classes going?',
];

/** How often an answer written elsewhere, such as another tab, is looked for. */
const answerCheckMs = 2_000;

function useBirthDate() {
  const { client } = useScopedSdk();
  const status = useAskStatus();
  const [value, setValue] = useState('');
  const saving = useSdkMutation('ask-birth-date');
  if (status.data?.access !== 'birth_date_needed') return undefined;
  return {
    value,
    onChange: setValue,
    saving: saving.pending,
    ...(saving.error != null
      ? {
          error: requestErrorMessage(
            saving.error,
            'Your birth date was not saved. Check it and try again.',
          ),
        }
      : {}),
    onSubmit: () =>
      void saving.execute(
        async () =>
          unwrap(
            await client.PUT('/api/v1/me/birth-date', {
              body: { birthDate: value },
            }),
          ),
        { intent: value, refresh: [status.refetch] },
      ),
  };
}

function useRating(conversationId: string) {
  const { client, scopeKey } = useScopedSdk();
  const [sent, setSent] = useState<{
    turnId: string;
    rating: AskTurn['rating'];
  }>();
  const saving = useSdkMutation('ask-rating');
  return (turn: AskTurn): NonNullable<Message['feedback']> => {
    const { turnId } = turn;
    const own = sent?.turnId === turnId;
    const rate = (
      rating: AskTurn['rating'],
      reasons: AskTurn['ratingReasons'] = [],
      note = '',
    ) => {
      setSent({ turnId, rating });
      void saving.execute(
        async () =>
          unwrap(
            await client.PUT('/api/v1/me/ask/turns/{turnId}/feedback', {
              params: { path: { turnId } },
              body: {
                rating,
                ...(reasons.length ? { reasons } : {}),
                ...(note ? { note } : {}),
              },
            }),
          ),
        {
          intent: JSON.stringify([turnId, rating, reasons, note]),
          refresh: [() => refreshAskConversation(scopeKey, conversationId)],
        },
      );
    };
    return {
      // Shown at once, and put back if it was not saved.
      rating: own && saving.pending ? sent.rating : turn.rating,
      state: saving.pending
        ? 'saving'
        : own && saving.error != null
          ? 'failed'
          : 'ready',
      onRate: (rating) => rate(rating),
      reasons: askRatingReasons,
      onExplain: (chosen, note) =>
        rate(
          'down',
          askRatingReasons
            .map(({ id }) => id)
            .filter((id) => chosen.includes(id)),
          note,
        ),
    };
  };
}

/** The person's conversation with Ask, in the side panel or on its own page. */
export function useAskView({
  mode,
  onExpand,
  onCollapse,
  onClose,
}: {
  mode: 'panel' | 'workspace';
  onExpand?: () => void;
  onCollapse?: () => void;
  onClose?: () => void;
}): Conversation {
  const ask = useAsk();
  const { client, scopeKey } = useScopedSdk();
  const status = useAskStatus();
  const [pages, setPages] = useState(1);
  const { conversationId, pending } = ask;
  const conversations = useAskConversations(pages);
  const conversation = useAskConversation(conversationId);
  const birthDate = useBirthDate();
  const feedback = useRating(conversationId);
  const deleting = useSdkMutation('ask-delete');

  const here =
    pending && (pending.conversationId ?? '') === conversationId
      ? pending
      : undefined;
  const turns = conversation.data?.turns ?? [];
  const working = turns.find(({ state }) => state === 'working');
  useVisibleRefresh(working !== undefined, conversation.refetch, answerCheckMs);

  const written = turns.flatMap((turn, index): Message[] => {
    const { answer, failure, question, state } = turn;
    const limits = answer && askLimits(answer);
    const offer = answer?.action?.appointment;
    const change = answer ? offeredChange(answer) : undefined;
    const choices = answer ? appointmentChoices(answer) : [];
    const last = index === turns.length - 1;
    return [
      { id: `${turn.turnId}:question`, author: 'user', body: question },
      {
        id: turn.turnId,
        author: 'assistant',
        body: answer?.blocks.map(({ text }) => text).join('\n') ?? '',
        ...(answer
          ? {
              blocks: askBlocks(answer),
              evidence: askEvidence(answer),
              evidenceLabel: 'Records used',
              copyText: askCopyText(answer),
              feedback: feedback(turn),
              ...(offer || change || choices.length || limits
                ? {
                    children: (
                      <>
                        {offer && <AppointmentOffer offer={offer} />}
                        {change && <AppointmentAction change={change} />}
                        {choices.length > 0 && (
                          <AppointmentChoices choices={choices} />
                        )}
                        {limits && (
                          <Typography as="p" variant="caption" tone="muted">
                            {limits}
                          </Typography>
                        )}
                      </>
                    ),
                  }
                : {}),
            }
          : {
              reply:
                state === 'working'
                  ? {
                      kind: 'writing' as const,
                      label: askStageLabel(turn.stage),
                    }
                  : {
                      ...(state === 'stopped'
                        ? { kind: 'stopped' as const }
                        : {
                            kind: 'failed' as const,
                            reason: failure?.message ?? 'There is no answer.',
                          }),
                      ...(last && !here
                        ? { onRetry: () => ask.ask(question) }
                        : {}),
                    },
            }),
      },
    ];
  });
  // Once the conversation holds the question itself, it is not shown twice.
  const waiting: Message[] =
    here && (here.problem || !working)
      ? [
          { id: 'sending:question', author: 'user', body: here.question },
          {
            id: 'sending',
            author: 'assistant',
            body: '',
            reply: here.problem
              ? {
                  kind: 'failed',
                  reason: here.problem,
                  onRetry: ask.resend,
                }
              : { kind: 'writing', label: askStageLabel(here.turn?.stage) },
          },
        ]
      : [];

  const statusFailed = status.error != null && !status.data;
  const unread =
    conversationId !== '' && !conversation.data && conversation.error != null;
  const failedRead = statusFailed ? status : unread ? conversation : undefined;
  const stoppable = pending?.turn?.turnId ?? working?.turnId;
  const failure =
    ask.refusal ??
    ask.stopProblem ??
    (deleting.error != null
      ? requestErrorMessage(
          deleting.error,
          'The conversation was not deleted. Try again.',
        )
      : undefined);
  const unavailable =
    status.data?.access === 'minor'
      ? 'Ask is available to people 18 and older.'
      : status.data && !status.data.available && !birthDate
        ? 'Ask is not available right now. Try again later.'
        : undefined;
  const listed = conversations.data?.items ?? [];

  return {
    title: 'Ask',
    mode,
    context: 'Answers use only what you can already see in Becomuna.',
    boundary: 'Ask can make mistakes. Check the linked records.',
    enabled: true,
    maxLength: longestQuestion,
    threads: listed.map(({ conversationId: id, title }) => ({ id, title })),
    activeId: conversationId,
    messages: [...written, ...waiting],
    // One question at a time, wherever it was asked.
    sending: Boolean(pending && !pending.problem) || working !== undefined,
    onStop: () => {
      if (stoppable) ask.stop(stoppable);
    },
    stopping: ask.stopping || !stoppable,
    loading:
      (!status.data && !statusFailed) ||
      (conversationId !== '' && !conversation.data && !unread),
    ...(failedRead
      ? {
          loadFailure: {
            message: requestErrorMessage(failedRead.error, 'Ask did not load.'),
            onRetry: () => void failedRead.refetch(),
          },
        }
      : {}),
    ...(failure ? { failure } : {}),
    ...(unavailable ? { unavailable } : {}),
    ...(birthDate ? { birthDate } : {}),
    ...(conversations.data?.more
      ? {
          onLoadMoreThreads: () => setPages((shown) => shown + 1),
          loadingMoreThreads: conversations.loading,
        }
      : {}),
    draft: ask.draft,
    suggestions,
    onDraftChange: ask.setDraft,
    onSubmit: () => ask.ask(ask.draft.trim()),
    onChoose: ask.choose,
    onNew: () => ask.choose(''),
    onDelete: () => {
      if (!conversationId) return;
      void deleting.execute(
        async () =>
          unwrap(
            await client.DELETE(
              '/api/v1/me/ask/conversations/{conversationId}',
              { params: { path: { conversationId } } },
            ),
          ),
        {
          intent: conversationId,
          onAccepted: () => ask.choose(''),
          refresh: [() => refreshAskList(scopeKey)],
        },
      );
    },
    ...(onExpand ? { onExpand } : {}),
    ...(onCollapse ? { onCollapse } : {}),
    ...(onClose ? { onClose } : {}),
  };
}
