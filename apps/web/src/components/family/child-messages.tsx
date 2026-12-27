import {
  Button,
  DashboardPanel,
  DisclosureSection,
  RecordList,
  RecordRow,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../../lib/api.js';
import { useChildMessages, useChildThreads } from '../../lib/child-messages.js';
import { formatDateTime } from '../../lib/format.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { CollectionState } from '../collection-state.js';
import { MessageThreadPanel } from '../message-thread-panel.js';

function ChildConversation({
  learnerId,
  threadId,
  subject,
  staffName,
}: {
  learnerId: string;
  threadId: string;
  subject: string;
  staffName: string;
}) {
  const { client, headers } = useScopedSdk();
  const messages = useChildMessages(learnerId, threadId);
  return (
    <CollectionState
      query={messages}
      itemCount={messages.data?.items.length ?? 0}
      loadingLabel="Loading conversation."
      emptyLabel="No messages to show"
      incompleteLabel="Some messages may be missing."
    >
      <MessageThreadPanel
        title={subject}
        description={`With ${staffName}. You can read it, but not reply.`}
        messages={(messages.data?.items ?? []).map((message) => ({
          id: message.messageId,
          authorName: message.authorName,
          isOwn: false,
          body: message.body,
          sentAt: message.sentAt,
          hidden: false,
        }))}
        complete
        onReport={async (messageId, reason) =>
          unwrap(
            await client.POST(
              '/api/v1/me/communication-threads/{threadId}/messages/{messageId}/report',
              {
                headers,
                params: { path: { threadId, messageId } },
                body: { reason },
              },
            ),
          )
        }
        onRefresh={() => void messages.refetch()}
      />
    </CollectionState>
  );
}

function ChildThreads({
  learnerId,
  childName,
}: {
  learnerId: string;
  childName: string;
}) {
  const threads = useChildThreads(learnerId);
  const [selectedId, setSelectedId] = useState<string>();
  const items = [...(threads.data?.items ?? [])].sort((a, b) =>
    (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''),
  );
  const selected = items.find((item) => item.threadId === selectedId);
  return (
    <CollectionState
      query={threads}
      itemCount={items.length}
      loadingLabel="Loading conversations."
      emptyLabel="No conversations yet"
      emptyDescription={`New private messages between staff and ${childName} appear here until ${childName} is 18.`}
      incompleteLabel="Some conversations may be missing."
    >
      <Stack>
        <RecordList label="Conversations with staff" presentation="plain">
          {items.map((item) => (
            <RecordRow
              key={item.threadId}
              title={item.subject}
              context={`${item.staffName}, ${item.organizationName}`}
              {...(item.lastMessageAt
                ? { detail: formatDateTime(item.lastMessageAt) }
                : {})}
              actions={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-expanded={item.threadId === selectedId}
                  aria-label={`${item.threadId === selectedId ? 'Close' : 'Read'} ${item.subject}`}
                  onClick={() =>
                    setSelectedId(
                      item.threadId === selectedId ? undefined : item.threadId,
                    )
                  }
                >
                  {item.threadId === selectedId ? 'Close' : 'Read'}
                </Button>
              }
            />
          ))}
        </RecordList>
        {selected ? (
          <ChildConversation
            key={selected.threadId}
            learnerId={learnerId}
            threadId={selected.threadId}
            subject={selected.subject}
            staffName={selected.staffName}
          />
        ) : null}
      </Stack>
    </CollectionState>
  );
}

/** What staff and the child write to each other, for the guardian to read. */
export function ChildMessages({
  learnerId,
  childName,
  open,
  onOpenChange,
}: {
  learnerId: string;
  childName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <DashboardPanel title="Messages">
      <DisclosureSection
        id="messages"
        title="Messages with staff"
        description={`Private messages between staff and ${childName}. Both of them are told that guardians can read these.`}
        headingLevel="h3"
        open={open}
        onOpenChange={onOpenChange}
      >
        {open ? (
          <ChildThreads learnerId={learnerId} childName={childName} />
        ) : null}
      </DisclosureSection>
    </DashboardPanel>
  );
}
