import type {
  MessagePane,
  MessageRow,
  MessagesPageProps,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { requestErrorMessage } from '../../lib/api-error.js';
import { unwrap } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { defined, firstName } from '../../lib/messages.js';
import { useUnsavedChangesRegistration } from '../../lib/unsaved-changes.js';
import {
  useAlertMessages,
  useMessagePolling,
  useTeamAlerts,
} from '../../lib/use-messages.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../../lib/use-sdk-mutation.js';

const emergency =
  'Becomuna is not an emergency service. If someone is in immediate danger, call your local emergency number first.';

/**
 * The safeguarding team's alerts as a mailbox. It is another way into the
 * existing alerts and cases: taking one up is the same triage command, and
 * alerts never enter the inbox, its search or a class.
 */
export function useSafety(
  selected: string | undefined,
  active: boolean,
): {
  team: boolean;
  waiting: number;
  rows: MessagesPageProps['list']['rows'];
  pane: () => MessagePane;
  refetch: () => Promise<void>;
  refetchPane: () => Promise<void>;
} {
  const { client, headers } = useScopedSdk();
  const { team, alerts } = useTeamAlerts();
  useMessagePolling(alerts, Boolean(team));
  const [opened, setOpened] = useState<readonly string[]>([]);
  // A reply draft belongs to one alert.
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const body = drafts[selected ?? ''] ?? '';
  const setBody = (value: string) =>
    setDrafts((prior) => ({ ...prior, [selected ?? '']: value }));
  const revealed = selected && opened.includes(selected) ? selected : undefined;
  const messages = useAlertMessages(active ? revealed : undefined);
  const take = useSdkMutation<unknown>(`take:${selected ?? ''}`);
  const reply = useSdkMutation<unknown>(`reply:${selected ?? ''}`);
  const [owner] = useState(() => Symbol('safety-reply'));
  useUnsavedChangesRegistration(
    owner,
    Object.values(drafts).some((draft) => draft.trim() !== ''),
  );
  const items = alerts.data ?? [];
  const waiting = items.filter((item) => !item.caseState).length;
  const current = items.find((item) => item.reportId === selected);

  const rows: MessagesPageProps['list']['rows'] = alerts.data
    ? {
        kind: 'ready',
        value: items.map((item): MessageRow => {
          const known = opened.includes(item.reportId);
          return defined({
            id: item.reportId,
            name: known ? item.learnerName : 'Alert from a learner',
            icon: known ? undefined : ('security' as const),
            preview: `Last message ${formatDateTime(item.lastMessageAt)}`,
            status: item.caseState
              ? { label: 'Taken up', tone: 'success' as const }
              : { label: 'Waiting', tone: 'danger' as const },
          });
        }),
      }
    : alerts.error
      ? { kind: 'error', message: 'Safety alerts could not be loaded.' }
      : { kind: 'loading' };

  function pane(): MessagePane {
    if (!selected)
      return {
        kind: 'none',
        title: 'Choose an alert',
        description: 'Open one to see who sent it.',
      };
    if (!alerts.data) return { kind: 'loading' };
    if (!current)
      return {
        kind: 'restricted',
        message: 'This safety alert is not available to you.',
      };
    if (!revealed)
      return {
        kind: 'sealed',
        title: current.caseState
          ? 'This alert has been taken up'
          : 'A learner is waiting for a reply',
        description: `Sent ${formatDateTime(current.sentAt)}. The name and message appear when you open it.`,
        actionLabel: 'Open alert',
        onOpen: () => setOpened((prior) => [...prior, current.reportId]),
        notice: emergency,
      };
    if (messages.error && !messages.data)
      return {
        kind: 'error',
        message: 'This safety alert could not be opened.',
      };
    if (!messages.data) return { kind: 'loading' };
    const problem = take.error
      ? requestErrorMessage(take.error, 'This alert could not be taken up.')
      : undefined;
    const taken = Boolean(current.caseState);
    const path = { reportId: current.reportId };
    const text = body.trim();
    return defined({
      kind: 'conversation' as const,
      id: current.reportId,
      title: current.learnerName,
      context: `Learner, sent ${formatDateTime(current.sentAt)}`,
      status: taken
        ? { label: 'Taken up', tone: 'success' as const }
        : { label: 'Waiting', tone: 'danger' as const },
      notice: problem
        ? { tone: 'danger' as const, text: problem }
        : { tone: 'attention' as const, text: emergency },
      messages: messages.data.items.map((item) => ({
        id: item.messageId,
        author: item.authorName,
        body: item.body,
        timeLabel: formatDateTime(item.sentAt),
        own: item.isOwn,
      })),
      primaryAction: taken
        ? undefined
        : {
            label: 'Take this up',
            pending: take.pending,
            onSelect: () =>
              void take.execute(
                async (idempotencyKey) =>
                  unwrap(
                    await client.POST(
                      '/api/v1/safeguarding-reports/{reportId}/triage',
                      {
                        headers,
                        params: { path },
                        body: {
                          operationId: team ?? '',
                          reason: 'Taken up in Messages to reply.',
                          idempotencyKey,
                        },
                      },
                    ),
                  ),
                { refresh: [alerts.refetch, messages.refetch] },
              ),
          },
      composer:
        taken && messages.data.canPost
          ? {
              label: `Reply to ${firstName(current.learnerName)}`,
              audience: `${firstName(current.learnerName)} and the safeguarding team can read this. Guardians cannot.`,
              sendLabel: 'Send reply',
              value: { subject: '', body },
              onChange: (draft: { body: string }) => setBody(draft.body),
              onSend: () =>
                text
                  ? void reply.execute(
                      async (idempotencyKey) =>
                        unwrap(
                          await client.POST(
                            '/api/v1/safety-alerts/{reportId}/messages',
                            {
                              headers,
                              params: { path },
                              body: { body: text, idempotencyKey },
                            },
                          ),
                        ),
                      {
                        intent: text,
                        onAccepted: () => setBody(''),
                        refresh: [messages.refetch, alerts.refetch],
                      },
                    )
                  : undefined,
              state: reply.pending
                ? { kind: 'sending' as const }
                : reply.error
                  ? {
                      kind: 'failed' as const,
                      message: `Not sent. ${requestErrorMessage(reply.error, 'Check your connection and try again.')}`,
                    }
                  : { kind: 'editing' as const },
            }
          : undefined,
      readOnlyReason: taken
        ? 'You can read this alert, but not reply.'
        : 'Take this up to reply. The rest of the team will see that it is taken.',
    });
  }
  return {
    team: Boolean(team),
    waiting,
    rows,
    pane,
    refetch: alerts.refetch,
    refetchPane: messages.refetch,
  };
}
