import { Button, type MenuItem } from '@becomuna/brentwood';
import type { MessagePane } from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { requestErrorMessage } from '../../lib/api-error.js';
import { putToStorage, unwrap } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import {
  openMessageFile,
  sendMessageFiles,
  type ChosenFile,
  type MessageFile,
} from '../../lib/message-files.js';
import {
  defined,
  isDiscussion,
  readOnlyReason,
  replyAudience,
  threadKindLabels,
  type MessageThread,
} from '../../lib/messages.js';
import { useKeepDeviceDraft } from '../../lib/device-draft.js';
import { useDeviceDraftKey } from '../../lib/device-draft-key.js';
import { readDeviceDraft } from '../../lib/device-draft-storage.js';
import { useUnsavedChangesRegistration } from '../../lib/unsaved-changes.js';
import {
  useDiscussionStates,
  useMessageFiles,
  useMessagePolling,
  usePrivateContext,
  useThreadMessages,
} from '../../lib/use-messages.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../../lib/use-sdk-mutation.js';
import {
  acknowledgeConversation,
  conversationReadPlan,
} from '../../lib/conversation-read-receipt.js';
import { useConversationReadReceipt } from '../../lib/use-conversation-read-receipt.js';
import { withRecord } from './conversation-notice.js';
import { MessageFileButtons, MessageFileChoice } from './message-files.js';
import { MessageReasonForm } from './message-reason-form.js';

type Tool = 'report' | 'hide' | 'concern';
const toolLabels: Record<Tool, string> = {
  report: 'Report this message',
  hide: 'Hide this message',
  concern: 'Report a concern about this',
};

/** One open conversation: its messages, reply, follow-up flag and commands. */
export function useConversation(input: {
  /** Undefined until a conversation is chosen. */
  thread: MessageThread | undefined;
  /** Beside a class feed, where the title is the post itself. */
  besideFeed: boolean;
  classTag: Extract<MessagePane, { kind: 'conversation' }>['classTag'];
  onOpenPerson: (personId: string, name: string) => void;
  /** Opens the safety report form about someone. Undefined when it is not the reader's to file. */
  onConcern: ((personId: string) => (() => void) | undefined) | undefined;
  onClose: () => void;
  refresh: () => Promise<void>;
}): { pane: MessagePane | undefined; retry: () => Promise<void> } {
  const { thread, refresh } = input;
  const threadId = thread?.threadId ?? '';
  const { client, headers, scopeKey } = useScopedSdk();
  const history = useThreadMessages(thread?.threadId);
  useMessagePolling(history, Boolean(thread));
  const privateThread = thread?.threadKind === 'private' && !thread.classId;
  const context = usePrivateContext(privateThread ? threadId : undefined);
  const files = useMessageFiles(privateThread ? threadId : undefined);
  const discussions = useDiscussionStates(
    thread?.canModerate && isDiscussion(thread)
      ? (thread.classId ?? undefined)
      : undefined,
  );
  useMessagePolling(files, privateThread);
  // Drafts stay with their conversation while the reader looks at another.
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const body = drafts[threadId] ?? '';
  const setBody = (value: string) =>
    setDrafts((prior) => ({ ...prior, [threadId]: value }));
  // Files wait here until their message is sent; they are not kept on the device.
  const [waiting, setWaiting] = useState<
    Readonly<Record<string, readonly ChosenFile[]>>
  >({});
  const chosenFiles = waiting[threadId] ?? [];
  const setFiles = (next: readonly ChosenFile[]) =>
    setWaiting((prior) => ({ ...prior, [threadId]: next }));
  const draftKey = useDeviceDraftKey('message-reply')(threadId);
  if (threadId && drafts[threadId] === undefined)
    setBody(readDeviceDraft<{ body: string }>(draftKey, '')?.body ?? '');
  const [active, setActive] = useState<{
    threadId: string;
    tool: Tool;
    messageId?: string;
  }>();
  const tool = active?.threadId === threadId ? active.tool : undefined;
  const chosen = tool ? active?.messageId : undefined;
  const reply = useSdkMutation(threadId);
  const command = useSdkMutation(threadId);
  const opening = useSdkMutation(threadId);
  const [owner] = useState(() => Symbol('message-reply'));
  useUnsavedChangesRegistration(
    owner,
    Object.values(drafts).some((draft) => draft.trim() !== '') ||
      Object.values(waiting).some((list) => list.length > 0),
  );

  useKeepDeviceDraft(owner, draftKey, '', { body }, body.trim() !== '');

  const messages = [...(history.data?.items ?? [])].sort(
    (a, b) =>
      Date.parse(a.sentAt) - Date.parse(b.sentAt) ||
      a.messageId.localeCompare(b.messageId),
  );
  const receipt = useConversationReadReceipt(
    scopeKey,
    threadId,
    conversationReadPlan(
      messages,
      Boolean(history.data && thread?.markedUnread),
    ),
    (plan) =>
      acknowledgeConversation(
        plan,
        async (messageId) =>
          unwrap(
            await client.POST(
              '/api/v1/me/communication-threads/{threadId}/messages/{messageId}/read',
              { headers, params: { path: { threadId, messageId } } },
            ),
          ),
        async () =>
          unwrap(
            await client.PUT(
              '/api/v1/me/communication-threads/{threadId}/mark',
              {
                headers,
                params: { path: { threadId } },
                body: { unread: false },
              },
            ),
          ),
      ),
    refresh,
  );

  const retry = history.refetch;
  if (!thread) return { pane: undefined, retry };
  if (history.error && !history.data)
    return {
      pane: {
        kind: 'error',
        message: requestErrorMessage(
          history.error,
          'This conversation could not be opened.',
        ),
      },
      retry,
    };
  if (!history.data) return { pane: { kind: 'loading' }, retry };

  const path = { threadId };
  const mark = (change: { followUp?: boolean; unread?: boolean }) =>
    command.execute(
      async () =>
        unwrap(
          await client.PUT('/api/v1/me/communication-threads/{threadId}/mark', {
            headers,
            params: { path },
            body: change,
          }),
        ),
      { refresh: [refresh] },
    );
  const discussion = discussions.data?.find(
    (item) => item.threadId === threadId,
  );
  const peer = context.data;
  const others = messages.some((message) => !message.isOwn && !message.hidden);
  const visible = messages.some((message) => !message.hidden);
  const concern = input.onConcern;
  const privateConcern =
    thread.threadKind === 'private' && thread.peerId
      ? concern?.(thread.peerId)
      : undefined;
  const discussionConcern =
    thread.threadKind !== 'private' &&
    messages.some((message) => !message.isOwn && concern?.(message.authorId));
  const items: MenuItem[] = [
    { id: 'unread', label: 'Mark as unread' },
    ...(others ? [{ id: 'report', label: 'Report a message' }] : []),
    ...(thread.canModerate && visible
      ? [{ id: 'hide', label: 'Hide a message' }]
      : []),
    ...(discussion?.canManage
      ? [
          {
            id: 'lock',
            label: discussion.locked ? 'Unlock discussion' : 'Lock discussion',
          },
        ]
      : []),
    ...(peer && (peer.blocked || peer.canBlock)
      ? [
          {
            id: 'block',
            label: `${peer.blocked ? 'Unblock' : 'Block'} ${peer.peerName}`,
          },
        ]
      : []),
    ...(privateConcern || discussionConcern
      ? [
          {
            id: 'concern',
            label: 'Report a safety concern',
            destructive: true,
            separatorBefore: true,
          },
        ]
      : []),
  ];
  function select(id: string) {
    if (id === 'unread') {
      void command.execute(
        async () => {
          await receipt.pause();
          try {
            return unwrap(
              await client.PUT(
                '/api/v1/me/communication-threads/{threadId}/mark',
                { headers, params: { path }, body: { unread: true } },
              ),
            );
          } catch (cause) {
            receipt.resume();
            throw cause;
          }
        },
        {
          intent: 'mark-unread',
          onAccepted: () => {
            input.onClose();
            // Closing changes the command's scope. Start the inbox readback
            // here instead of letting a detached mutation skip its refresh.
            return refresh();
          },
        },
      );
    } else if (id === 'lock' && discussion && thread?.classId) {
      const { classId } = thread;
      void command.execute(
        async (idempotencyKey) =>
          unwrap(
            await client.POST(
              '/api/v1/classes/{classId}/discussions/{threadId}/lock',
              {
                headers,
                params: { path: { classId, threadId } },
                body: {
                  locked: !discussion.locked,
                  expectedHead: discussion.headEventId,
                  idempotencyKey,
                },
              },
            ),
          ),
        {
          intent: `lock:${discussion.headEventId}`,
          refresh: [discussions.refetch, refresh],
        },
      );
    } else if (id === 'block' && peer) {
      void command.execute(
        async () =>
          unwrap(
            await client.PUT(
              '/api/v1/me/communication-threads/{threadId}/block',
              { headers, params: { path }, body: { blocked: !peer.blocked } },
            ),
          ),
        { refresh: [context.refetch, refresh] },
      );
    } else if (id === 'concern' && privateConcern) privateConcern();
    else if (id === 'report' || id === 'hide' || id === 'concern')
      setActive(tool === id ? undefined : { threadId, tool: id });
  }
  function messageTool(message: (typeof messages)[number]) {
    if (!tool || message.hidden) return undefined;
    if (tool !== 'hide' && message.isOwn) return undefined;
    const open = tool === 'concern' ? concern?.(message.authorId) : undefined;
    if (tool === 'concern' && !open) return undefined;
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={
          open ??
          (() => setActive({ threadId, tool, messageId: message.messageId }))
        }
      >
        {toolLabels[tool]}
      </Button>
    );
  }
  const target = messages.find((message) => message.messageId === chosen);
  const send = () => {
    const text = body.trim();
    if (!text) return;
    void reply.execute(
      async (idempotencyKey) => {
        const fileIds = await sendMessageFiles(
          chosenFiles,
          { client, headers, threadId },
          putToStorage,
        );
        return unwrap(
          await client.POST(
            '/api/v1/me/communication-threads/{threadId}/messages',
            {
              headers,
              params: { path },
              body: {
                body: text,
                ...(fileIds.length ? { fileIds } : {}),
                idempotencyKey,
              },
            },
          ),
        );
      },
      {
        intent: JSON.stringify([text, chosenFiles.map((item) => item.key)]),
        onAccepted: () => {
          setBody('');
          setFiles([]);
        },
        refresh: [history.refetch, files.refetch, refresh],
      },
    );
  };
  const commandProblem = command.error
    ? requestErrorMessage(command.error, 'That could not be saved.')
    : opening.error
      ? requestErrorMessage(opening.error, 'The file could not be opened.')
      : undefined;
  const filesOf = new Map<string, MessageFile[]>();
  for (const file of files.data?.items ?? [])
    filesOf.set(file.messageId, [...(filesOf.get(file.messageId) ?? []), file]);
  const openFile = (file: MessageFile) =>
    void opening.execute(() =>
      openMessageFile(file.fileId, { client, headers, threadId }),
    );
  const notAllFiles = files.error
    ? 'Files in this conversation could not be loaded.'
    : files.data?.complete === false
      ? 'Only the newest files of this conversation are shown.'
      : undefined;

  const messagesById = new Map(
    messages.map((message) => [message.messageId, message]),
  );
  const pane = defined({
    kind: 'conversation' as const,
    id: threadId,
    title: input.besideFeed ? 'Thread' : thread.subject,
    context: input.besideFeed
      ? thread.subject
      : thread.aboutName
        ? `About ${thread.aboutName}`
        : undefined,
    classTag: input.classTag,
    kindLabel: input.besideFeed
      ? undefined
      : threadKindLabels[thread.threadKind],
    status:
      thread.state === 'open'
        ? undefined
        : {
            label: thread.state === 'locked' ? 'Locked' : 'Ended',
            tone: 'neutral' as const,
          },
    notice: withRecord(
      thread.about,
      commandProblem
        ? { tone: 'danger' as const, text: commandProblem }
        : peer?.blocked
          ? {
              tone: 'info' as const,
              text: `You blocked ${peer.peerName}. Neither of you can send messages to the other.`,
            }
          : !history.data.complete || notAllFiles
            ? {
                tone: 'info' as const,
                text: history.data.complete
                  ? notAllFiles
                  : 'Only part of this conversation could be loaded.',
              }
            : undefined,
    ),
    messages: messages.map((message) => {
      const parent = message.replyToId
        ? messagesById.get(message.replyToId)
        : undefined;
      return defined({
        id: message.messageId,
        author: message.authorName,
        body: message.hidden
          ? 'This message was hidden by a moderator.'
          : message.body,
        timeLabel: formatDateTime(message.sentAt),
        own: message.isOwn,
        onOpenAuthor: message.isOwn
          ? undefined
          : () => input.onOpenPerson(message.authorId, message.authorName),
        replyTo:
          parent && !parent.hidden
            ? { author: parent.authorName, excerpt: parent.body.slice(0, 120) }
            : undefined,
        actions: filesOf.has(message.messageId) ? (
          <>
            <MessageFileButtons
              files={filesOf.get(message.messageId) ?? []}
              onOpen={openFile}
            />
            {messageTool(message)}
          </>
        ) : (
          messageTool(message)
        ),
      });
    }),
    followUp: {
      active: thread.followUp,
      onToggle: () => void mark({ followUp: !thread.followUp }),
      pending: command.pending,
    },
    menu: { items, onSelect: select },
    controls:
      tool && target ? (
        <MessageReasonForm
          key={`${tool}:${target.messageId}`}
          command={tool === 'hide' ? 'hide' : 'report'}
          threadId={threadId}
          messageId={target.messageId}
          onDone={() => {
            if (tool === 'hide') {
              setActive(undefined);
              void history.refetch();
              void refresh();
            }
          }}
        />
      ) : thread.canPost && files.data?.canSend ? (
        <MessageFileChoice
          key={threadId}
          files={chosenFiles}
          onChange={setFiles}
          disabled={reply.pending}
        />
      ) : undefined,
    composer: thread.canPost
      ? {
          ...replyAudience(thread),
          value: { subject: '', body },
          onChange: (draft: { body: string }) => setBody(draft.body),
          onSend: send,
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
    readOnlyReason: thread.canPost ? undefined : readOnlyReason(thread),
  });
  return { pane, retry };
}
