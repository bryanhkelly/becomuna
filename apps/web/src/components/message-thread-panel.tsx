import { Button, StatusBadge, Notice, Panel } from '@becomuna/brentwood';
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
  onReport?: (messageId: string, reason: string) => Promise<unknown>;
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
  onReport,
  onRefresh,
}: MessageThreadPanelProps) {
  const [composerRevision, setComposerRevision] = useState(0);
  const [replyToId, setReplyToId] = useState<string>();
  const [reportingId, setReportingId] = useState<string>();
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
    <Panel title={title} description={description}>
      {readError ? (
        <Notice tone="danger" announcement="assertive">
          {readError}
        </Notice>
      ) : null}
      {onPost && replyTarget ? (
        <Notice tone="info">
          Replying to{' '}
          {replyTarget.isOwn ? 'your message' : replyTarget.authorName}.
          <Button
            type="button"
            variant="secondary"
            onClick={() => setReplyToId(undefined)}
          >
            Cancel reply
          </Button>
        </Notice>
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
        <Notice tone="info">
          Only part of the discussion could be loaded. Earlier or later messages
          may be missing.
        </Notice>
      ) : ordered.length === 0 ? (
        <Notice tone="info">No messages yet.</Notice>
      ) : null}
      {ordered.map((message) => (
        <Panel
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
          (onReport && !message.isOwn && !message.hidden) ||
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
              {onReport && !message.isOwn && !message.hidden ? (
                <Button
                  type="button"
                  variant="outline"
                  aria-expanded={reportingId === message.id}
                  onClick={() =>
                    setReportingId((current) =>
                      current === message.id ? undefined : message.id,
                    )
                  }
                >
                  Report
                </Button>
              ) : null}
            </div>
          ) : null}
          {onReport && reportingId === message.id ? (
            <OperationForm
              compact
              fields={[
                {
                  name: 'reason',
                  label: 'What is wrong with this message?',
                  type: 'textarea',
                  required: true,
                },
              ]}
              submitLabel="Send report"
              successLabel="Reported. People who manage your organization will review it."
              onSubmit={(values) =>
                onReport(message.id, formText(values['reason']).trim())
              }
            />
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
        </Panel>
      ))}
    </Panel>
  );
}
