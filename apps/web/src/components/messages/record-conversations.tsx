import {
  Notice,
  Panel,
  RecordList,
  RecordRow,
  Stack,
  Typography,
} from '@becomuna/brentwood';
import { apiHeaders, unwrap } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import type { MessageRecordRef } from '../../lib/message-records.js';
import { contactOption } from '../../lib/private-messages.js';
import { recordPath } from '../../lib/record-routes.js';
import { useMessageRecord } from '../../lib/use-message-record.js';
import { useRecordConversations } from '../../lib/use-record-conversations.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { OperationForm, formText } from '../operation-form.js';

/**
 * Writing about a record without leaving it, and the conversations about it
 * so far. The server names whom the reader may write to; a reader who may
 * write to nobody and has no conversation sees `unavailable`, or nothing.
 */
export function RecordConversations({
  record,
  title,
  description,
  subject,
  unavailable,
}: {
  record: MessageRecordRef;
  title: string;
  description: string;
  /** What a new conversation is called unless the writer changes it. */
  subject: string;
  unavailable?: string;
}) {
  const { client, context } = useScopedSdk();
  const about = useMessageRecord(record);
  const conversations = useRecordConversations(record);
  const people = about.data?.people ?? [];
  const items = conversations.data?.items ?? [];
  if (
    (conversations.error && !conversations.data) ||
    (about.error && !about.data)
  )
    return (
      <Notice tone="attention">
        Messages about this could not be loaded. Reload the page to try again.
      </Notice>
    );
  if (!about.data || !conversations.data) return null;
  if (!people.length && !items.length)
    return unavailable ? (
      <Typography tone="muted">{unavailable}</Typography>
    ) : null;
  const { organizationId } = about.data.about;
  return (
    <Panel title={title} description={description}>
      <Stack>
        {items.length ? (
          <RecordList label={title} presentation="plain">
            {items.map((item) => (
              <RecordRow
                key={item.threadId}
                title={item.subject}
                href={recordPath({
                  kind: 'conversation',
                  threadId: item.threadId,
                })}
                context={`With ${item.peerName} · ${formatDateTime(item.lastMessage?.sentAt ?? item.startedAt)}`}
                detail={
                  item.lastMessage
                    ? `${item.lastMessage.own ? 'You' : item.lastMessage.authorName}: ${item.lastMessage.body}`
                    : 'No message can be shown.'
                }
              />
            ))}
          </RecordList>
        ) : null}
        {conversations.data.truncated ? (
          <Notice tone="info">
            Only the latest 100 conversations are listed. Older ones are in
            Messages.
          </Notice>
        ) : null}
        {people.length ? (
          <OperationForm
            draftKey={record.id}
            fields={[
              {
                name: 'recipientId',
                label: 'To',
                type: 'select',
                required: true,
                initialValue: people.length === 1 ? people[0]!.personId : '',
                options: people.map(contactOption).map((option) => ({
                  value: option.value,
                  label: `${option.label} (${option.description})`,
                })),
              },
              {
                name: 'subject',
                label: 'Subject',
                required: true,
                initialValue: subject.slice(0, 120),
                validate: (value) =>
                  formText(value).trim().length > 120
                    ? 'Use 120 characters or fewer.'
                    : undefined,
              },
              {
                name: 'body',
                label: 'Message',
                type: 'textarea',
                required: true,
                validate: (value) =>
                  formText(value).trim().length > 4000
                    ? 'Use 4,000 characters or fewer.'
                    : undefined,
              },
            ]}
            submitLabel="Send message"
            successLabel="Message sent."
            refresh={[conversations.refetch]}
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/organizations/{organizationId}/private-threads',
                  {
                    headers: apiHeaders(context),
                    params: { path: { organizationId } },
                    body: {
                      recipientId: formText(values.recipientId),
                      subject: formText(values.subject).trim(),
                      body: formText(values.body).trim(),
                      about: record,
                      idempotencyKey: values.idempotencyKey,
                    },
                  },
                ),
              )
            }
          />
        ) : null}
      </Stack>
    </Panel>
  );
}
