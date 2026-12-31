import { Button } from '@becomuna/brentwood';
import type { MessagePane, MessagesPageProps } from '@becomuna/brentwood/pages';
import { useEffect, useState } from 'react';
import { requestErrorMessage } from '../../lib/api-error.js';
import { useChildMessages, useChildThreads } from '../../lib/child-messages.js';
import { familyChildren, mayReadChildMessages } from '../../lib/family.js';
import {
  useDependents,
  useGuardianAuthorities,
} from '../../lib/family-queries.js';
import { formatDateTime } from '../../lib/format.js';
import { dayGroup, defined, firstName, shortTime } from '../../lib/messages.js';
import { useMessagePolling } from '../../lib/use-messages.js';
import { withRecord } from './conversation-notice.js';
import { MessageReasonForm } from './message-reason-form.js';

/**
 * A guardian's children in the sidebar, and the conversations each has with
 * staff. The guardian reads and reports; they never reply, and opening one
 * marks nothing read for the child.
 */
export function useFamily(input: {
  childId: string | undefined;
  threadId: string | undefined;
  search: string;
  onSearch: (value: string) => void;
}): {
  family: NonNullable<MessagesPageProps['family']>;
  list: MessagesPageProps['list'];
  pane: () => MessagePane;
  retryPane: () => void;
} {
  const { childId, threadId } = input;
  const dependents = useDependents();
  const authorities = useGuardianAuthorities();
  // Revalidate the relationship and permission while reading a child's messages.
  useMessagePolling(dependents, Boolean(childId));
  useMessagePolling(authorities, Boolean(childId));
  const held = authorities.data?.items ?? [];
  const children = familyChildren(dependents.data?.items ?? []).filter((item) =>
    mayReadChildMessages(held, item.personId),
  );
  const child = children.find((item) => item.personId === childId);
  const threads = useChildThreads(child?.personId);
  useMessagePolling(threads, Boolean(child));
  const items = threads.data?.items ?? [];
  const thread = items.find((item) => item.threadId === threadId);
  const messages = useChildMessages(child?.personId, thread?.threadId);
  useMessagePolling(messages, Boolean(thread));
  const [reporting, setReporting] = useState<{
    childId: string;
    threadId: string;
    messageId?: string;
  }>();
  const active =
    reporting?.childId === child?.personId && reporting?.threadId === threadId
      ? reporting
      : undefined;
  useEffect(() => {
    if (reporting && (!child || !thread || messages.error))
      setReporting(undefined);
  }, [reporting, child, thread, messages.error]);

  const known = dependents.data && authorities.data;
  const problem =
    (dependents.data ? undefined : dependents.error) ??
    (authorities.data ? undefined : authorities.error) ??
    (threads.data ? undefined : threads.error);
  const failure = problem
    ? {
        kind: 'error' as const,
        message: requestErrorMessage(
          problem,
          'These conversations could not be loaded.',
        ),
      }
    : undefined;
  const unavailable = {
    kind: 'restricted' as const,
    message: "This child's conversations are not available to you.",
  };
  const name = child ? firstName(child.name) : 'This child';
  const words = input.search.trim().toLocaleLowerCase();
  const list: MessagesPageProps['list'] = defined({
    title: child ? `${name}'s messages with staff` : 'Messages with staff',
    description: child
      ? `You can read these until ${name} is 18. ${name} and staff are told this.`
      : undefined,
    rows:
      failure ??
      (known && !child
        ? unavailable
        : threads.data
          ? {
              kind: 'ready' as const,
              value: items
                .filter((item) =>
                  [item.staffName, item.organizationName, item.subject]
                    .join(' ')
                    .toLocaleLowerCase()
                    .includes(words),
                )
                .sort((a, b) =>
                  (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''),
                )
                .map((item) => ({
                  id: item.threadId,
                  name: item.staffName,
                  subject: item.subject,
                  preview: item.organizationName,
                  time: shortTime(item.lastMessageAt),
                  dateLabel: dayGroup(item.lastMessageAt),
                })),
            }
          : { kind: 'loading' as const }),
    onRetry: () => {
      void dependents.refetch();
      void authorities.refetch();
      void threads.refetch();
    },
    footnote:
      threads.data && !threads.data.complete
        ? 'Only part of the conversation list was loaded.'
        : undefined,
    empty: words
      ? { title: 'No matches', description: 'Try a name or a subject.' }
      : {
          title: 'No conversations yet',
          description: `Private messages between staff and ${name} will appear here.`,
        },
    search: { value: input.search, onQueryChange: input.onSearch },
  });

  function pane(): MessagePane {
    if (!threadId) return { kind: 'none' };
    if (failure) return failure;
    if (!child || !thread)
      return (known && !child) || threads.data
        ? {
            kind: 'restricted',
            message: 'This conversation is not available to you.',
          }
        : { kind: 'loading' };
    if (!messages.data)
      return messages.error
        ? {
            kind: 'error',
            message: requestErrorMessage(
              messages.error,
              'This conversation could not be opened.',
            ),
          }
        : { kind: 'loading' };
    const shown = [...messages.data.items].sort(
      (a, b) =>
        Date.parse(a.sentAt) - Date.parse(b.sentAt) ||
        a.messageId.localeCompare(b.messageId),
    );
    return defined({
      kind: 'conversation' as const,
      id: thread.threadId,
      title: thread.subject,
      context: `${name} and ${thread.staffName}`,
      notice: withRecord(
        thread.about,
        messages.data.complete
          ? undefined
          : {
              tone: 'info' as const,
              text: 'Only part of this conversation could be loaded.',
            },
      ),
      messages: shown.map((message) =>
        defined({
          id: message.messageId,
          author: message.authorName,
          body: message.body,
          timeLabel: formatDateTime(message.sentAt),
          actions: active ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                setReporting({
                  childId: child.personId,
                  threadId: thread.threadId,
                  messageId: message.messageId,
                })
              }
            >
              Report this message
            </Button>
          ) : undefined,
        }),
      ),
      menu: shown.length
        ? {
            items: [{ id: 'report', label: 'Report a message' }],
            onSelect: () =>
              setReporting(
                active
                  ? undefined
                  : { childId: child.personId, threadId: thread.threadId },
              ),
          }
        : undefined,
      controls: active?.messageId ? (
        <MessageReasonForm
          key={active.messageId}
          command="report"
          threadId={thread.threadId}
          messageId={active.messageId}
        />
      ) : undefined,
      readOnlyReason: `This is between ${name} and ${thread.staffName}. You can read it, but not reply.`,
    });
  }
  return {
    family: children.map((item) => ({ id: item.personId, label: item.name })),
    list,
    pane,
    retryPane: () => void (thread ? messages.refetch() : list.onRetry?.()),
  };
}
