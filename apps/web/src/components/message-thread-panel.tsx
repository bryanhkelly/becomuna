import {
  Button,
  StatusBadge,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { formText, OperationForm } from './operation-form.js';

export interface CommunicationMessage {
  id: string;
  authorName: string;
  isOwn: boolean;
  body: string;
  sentAt: string;
  hidden: boolean;
  unread?: boolean;
  replyToId?: string | null;
}

interface MessageThreadPanelProps {
  title: string;
  description: string;
  messages: readonly CommunicationMessage[];
  complete: boolean;
  onPost?: (
    body: string,
    idempotencyKey: string,
    replyToId?: string,
  ) => Promise<unknown>;
  allowReplies?: boolean;
  onRead?: (messageId: string) => Promise<unknown>;
  onHide?: (
    messageId: string,
    reason: string,
    idempotencyKey: string,
  ) => Promise<unknown>;
  onRefresh: () => void;
}

// Application composition only: all visual primitives come from Brentwood.
// Domain consumers supply authorized SDK operations and scoped projections.
export function MessageThreadPanel({
  title,
  description,
  messages,
  complete,
  onPost,
  allowReplies = false,
  onRead,
  onHide,
  onRefresh,
}: MessageThreadPanelProps) {
  const [composerRevision, setComposerRevision] = useState(0);
  const [replyToId, setReplyToId] = useState<string>();
  const [pendingRead, setPendingRead] = useState<string>();
  const [readError, setReadError] = useState<string>();
  const ordered = [...messages].sort(
    (a, b) =>
      Date.parse(a.sentAt) - Date.parse(b.sentAt) || a.id.localeCompare(b.id),
  );
  const replyTarget = ordered.find(
    (message) => message.id === replyToId && !message.hidden,
  );
  async function acknowledge(messageId: string) {
    if (!onRead || pendingRead) return;
    setPendingRead(messageId);
    setReadError(undefined);
    try {
      await onRead(messageId);
      onRefresh();
    } catch (cause) {
      setReadError(
        cause instanceof Error
          ? cause.message
          : 'Message could not be marked read.',
      );
    } finally {
      setPendingRead(undefined);
    }
  }
  const formatter = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <WorkspacePanel title={title} description={description}>
      {readError ? (
        <WorkspaceNotice tone="danger" announcement="assertive">
          {readError}
        </WorkspaceNotice>
      ) : null}
      {onPost && replyTarget ? (
        <WorkspaceNotice tone="info">
          Replying to{' '}
          {replyTarget.isOwn ? 'your message' : replyTarget.authorName}.
          <Button
            type="button"
            variant="secondary"
            onClick={() => setReplyToId(undefined)}
          >
            Cancel reply
          </Button>
        </WorkspaceNotice>
      ) : null}
      {onPost ? (
        <OperationForm
          key={`${composerRevision}:${replyTarget?.id ?? ''}`}
          compact
          fields={[
            {
              name: 'body',
              label: 'Message',
              type: 'textarea',
              required: true,
            },
          ]}
          submitLabel="Post message"
          onSubmit={(values) =>
            onPost(
              formText(values['body']),
              formText(values['idempotencyKey']),
              replyTarget?.id,
            )
          }
          onSuccess={() => {
            setReplyToId(undefined);
            setComposerRevision((revision) => revision + 1);
            onRefresh();
          }}
        />
      ) : null}
      {!complete ? (
        <WorkspaceNotice tone="info">
          Only part of the discussion could be loaded. Earlier or later messages
          may be missing.
        </WorkspaceNotice>
      ) : ordered.length === 0 ? (
        <WorkspaceNotice tone="info">No messages yet.</WorkspaceNotice>
      ) : null}
      {ordered.map((message) => (
        <WorkspacePanel
          key={message.id}
          title={message.isOwn ? 'You' : message.authorName}
          description={`${formatter.format(new Date(message.sentAt))}${message.hidden ? ' · Hidden by moderation' : ''}`}
        >
          {message.replyToId ? (
            <p>
              Reply to{' '}
              {ordered.find((parent) => parent.id === message.replyToId)
                ?.authorName ?? 'an earlier message'}
            </p>
          ) : null}
          <p>{message.body}</p>
          {message.unread && !message.hidden ? (
            <StatusBadge>Unread</StatusBadge>
          ) : null}
          {(onRead && message.unread && !message.hidden) ||
          (onPost && allowReplies && !message.hidden) ? (
            <div className="action-row">
              {onRead && message.unread && !message.hidden ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={Boolean(pendingRead)}
                  loading={pendingRead === message.id}
                  onClick={() => void acknowledge(message.id)}
                >
                  Mark read
                </Button>
              ) : null}
              {onPost && allowReplies && !message.hidden ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setReplyToId(message.id)}
                >
                  Reply
                </Button>
              ) : null}
            </div>
          ) : null}
          {onHide && !message.hidden ? (
            <OperationForm
              compact
              fields={[
                {
                  name: 'reason',
                  label: 'Moderation reason',
                  required: true,
                },
              ]}
              submitLabel="Hide message"
              submitTone="danger"
              onSubmit={(values) =>
                onHide(
                  message.id,
                  formText(values['reason']),
                  formText(values['idempotencyKey']),
                )
              }
              onSuccess={onRefresh}
            />
          ) : null}
        </WorkspacePanel>
      ))}
    </WorkspacePanel>
  );
}
