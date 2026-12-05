import { WorkspaceNotice, WorkspacePanel } from '@becomuna/brentwood';
import { useState } from 'react';
import { formText, OperationForm } from './operation-form.js';

export interface CommunicationMessage {
  id: string;
  authorName: string;
  isOwn: boolean;
  body: string;
  sentAt: string;
  hidden: boolean;
}

interface MessageThreadPanelProps {
  title: string;
  description: string;
  messages: readonly CommunicationMessage[];
  complete: boolean;
  onPost?: (body: string, idempotencyKey: string) => Promise<unknown>;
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
  onHide,
  onRefresh,
}: MessageThreadPanelProps) {
  const [composerRevision, setComposerRevision] = useState(0);
  const ordered = [...messages].sort(
    (a, b) =>
      Date.parse(a.sentAt) - Date.parse(b.sentAt) || a.id.localeCompare(b.id),
  );
  const formatter = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <WorkspacePanel title={title} description={description}>
      {onPost ? (
        <OperationForm
          key={composerRevision}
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
            )
          }
          onSuccess={() => {
            setComposerRevision((revision) => revision + 1);
            onRefresh();
          }}
        />
      ) : null}
      {!complete ? (
        <WorkspaceNotice tone="info">
          Only part of the discussion could be loaded. Earlier or later
          messages may be missing.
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
          <p>{message.body}</p>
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
