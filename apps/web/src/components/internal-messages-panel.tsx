import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  EmptyState,
  Inline,
  QueryState,
  StatusBadge,
  Notice,
  Panel,
  Select,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useEffect, useState } from 'react';
import { unwrap } from '../lib/api.js';
import { explainNotFound } from '../lib/api-error.js';
import { lessonPlace } from '../lib/lesson-place.js';
import { isPersonalContext } from '../lib/personal-context.js';
import {
  canUseMessages,
  guardiansCanReadText,
} from '../lib/private-messages.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { MessageThreadPanel } from './message-thread-panel.js';
import { formText, OperationForm } from './operation-form.js';
import {
  PrivateMessageComposer,
  PrivateThreadControls,
  ReportedMessages,
} from './private-messages.js';
import { formatDateTime } from '../lib/format.js';
import { useGuardedNavigate } from './unsaved-changes-guard.js';

type Thread =
  paths['/api/v1/me/communication-threads']['get']['responses'][200]['content']['application/json']['items'][number];

const threadLabels: Record<Thread['threadKind'], string> = {
  private: 'Private correspondence',
  class_discussion: 'Class discussion',
  lesson_discussion: 'Lesson discussion',
  study_group: 'Study group',
  session_chat: 'Live classroom chat',
};

function errorMessage(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}

function dateTime(value: string | null) {
  return value ? formatDateTime(value) : 'No messages yet';
}

/** Who to write to, and whether guardians will be able to read it. */
function ClassRecipient({
  id,
  value,
  onChange,
  disabled,
  choices,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  choices: readonly {
    value: string;
    label: string;
    guardiansCanRead: boolean;
  }[];
}) {
  const shared = choices.find((choice) => choice.value === value);
  return (
    <div>
      <Select
        id={id}
        required
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Select an option</option>
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </Select>
      {shared?.guardiansCanRead ? (
        <Notice tone="info">{guardiansCanReadText}</Notice>
      ) : null}
    </div>
  );
}

function PrivateComposer({
  classId,
  personId,
  onCreated,
}: {
  classId: string;
  /** Someone already chosen in People. */
  personId?: string;
  onCreated: (threadId: string) => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [revision, setRevision] = useState(0);
  const contacts = useSdkQuery(
    `${scopeKey}:message-contacts:${classId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/message-contacts', {
              headers,
              signal,
              params: {
                path: { classId },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { signal },
      ),
  );
  const available = contacts.data?.items ?? [];
  const chosen = available.filter((contact) => contact.personId === personId);
  const choices = (chosen.length ? chosen : available).flatMap((contact) => [
    ...(contact.directAllowed
      ? [
          {
            value: contact.personId,
            label: contact.displayName,
            personId: contact.personId,
            guardianAuthorityId: undefined,
            guardiansCanRead: contact.guardiansCanRead,
          },
        ]
      : []),
    ...contact.guardianContexts.map((relationship) => ({
      value: `${contact.personId}:${relationship.guardianAuthorityId}`,
      label: `${contact.displayName} (regarding ${relationship.dependentName})`,
      personId: contact.personId,
      guardianAuthorityId: relationship.guardianAuthorityId,
      guardiansCanRead: false,
    })),
  ]);
  return (
    <Panel
      title="New private message"
      description="Choose who to write to. A message to a guardian is separate from the learner's own messages."
    >
      <QueryState
        loading={contacts.loading ? 'Loading contacts.' : undefined}
        error={errorMessage(
          explainNotFound(
            contacts.error,
            'Class messages open when the class starts and close when it ends. Until then, use Messages in the menu.',
          ),
        )}
        onRetry={() => void contacts.refetch()}
      >
        {contacts.data && !contacts.data.complete ? (
          <Notice tone="info">
            Not everyone could be loaded. Someone may be missing from this list.
          </Notice>
        ) : null}
        {personId && contacts.data && !chosen.length ? (
          <Notice tone="info">
            You cannot message that person here now. Choose someone else.
          </Notice>
        ) : null}
        {choices.length ? (
          <OperationForm
            key={revision}
            fields={[
              {
                name: 'recipient',
                label: 'Recipient',
                required: true,
                renderControl: ({ id, value, onChange, disabled }) => (
                  <ClassRecipient
                    id={id}
                    value={formText(value)}
                    onChange={onChange}
                    disabled={disabled}
                    choices={choices}
                  />
                ),
                ...(chosen.length && choices.length === 1 && choices[0]
                  ? { initialValue: choices[0].value }
                  : {}),
              },
              { name: 'subject', label: 'Subject', required: true },
              {
                name: 'body',
                label: 'Message',
                type: 'textarea',
                required: true,
              },
            ]}
            submitLabel="Send message"
            onSubmit={async (values) => {
              const recipient = choices.find(
                (choice) => choice.value === formText(values['recipient']),
              );
              if (!recipient) throw new Error('Choose who to write to.');
              const result = unwrap(
                await client.POST('/api/v1/classes/{classId}/private-threads', {
                  headers,
                  params: { path: { classId } },
                  body: {
                    recipientId: recipient.personId,
                    ...(recipient.guardianAuthorityId
                      ? { guardianAuthorityId: recipient.guardianAuthorityId }
                      : {}),
                    subject: formText(values['subject']),
                    body: formText(values['body']),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                }),
              );
              onCreated(result.threadId);
              return result;
            }}
            onSuccess={() => setRevision((value) => value + 1)}
          />
        ) : contacts.data ? (
          <EmptyState
            title="No one to message here"
            description="You can write to people who share a class with you, or with a child in your care."
          />
        ) : null}
      </QueryState>
    </Panel>
  );
}

function DiscussionComposer({
  classId,
  onCreated,
}: {
  classId: string;
  onCreated: (threadId: string) => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [revision, setRevision] = useState(0);
  const curriculum = useSdkQuery(
    `${scopeKey}:discussion-lessons:${classId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/classes/{classId}/curriculum/activities',
              {
                headers,
                signal,
                params: {
                  path: { classId },
                  query: { limit: 50, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal },
      ),
  );
  const lessons = Array.from(
    new Map(
      (curriculum.data?.items ?? []).map((item) => [
        item.lessonId,
        {
          value: item.lessonId,
          label: lessonPlace(item),
        },
      ]),
    ).values(),
  );
  return (
    <Panel
      title="Start a discussion"
      description="Start a discussion with the whole class, or about one lesson."
    >
      {curriculum.error ? (
        <Notice tone="info">
          Lesson choices are unavailable. A Class-wide discussion is still
          possible.
        </Notice>
      ) : null}
      <OperationForm
        key={revision}
        fields={[
          { name: 'subject', label: 'Discussion title', required: true },
          {
            name: 'lesson',
            label: 'Lesson (optional)',
            type: 'select',
            options: lessons,
          },
          {
            name: 'body',
            label: 'Opening prompt',
            type: 'textarea',
            required: true,
          },
        ]}
        submitLabel="Start discussion"
        onSubmit={async (values) => {
          const lessonId = formText(values['lesson']);
          if (
            lessonId &&
            !lessons.some((lesson) => lesson.value === lessonId)
          ) {
            throw new Error('Select a current pinned lesson.');
          }
          const result = unwrap(
            await client.POST('/api/v1/classes/{classId}/discussions', {
              headers,
              params: { path: { classId } },
              body: {
                subject: formText(values['subject']),
                body: formText(values['body']),
                ...(lessonId ? { lessonId } : {}),
                idempotencyKey: formText(values['idempotencyKey']),
              },
            }),
          );
          onCreated(result.threadId);
          return result;
        }}
        onSuccess={() => setRevision((value) => value + 1)}
      />
    </Panel>
  );
}

function DiscussionLifecycle({
  thread,
  onRefresh,
}: {
  thread: Thread & { classId: string };
  onRefresh: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const discussions = useSdkQuery(
    `${scopeKey}:discussion-head:${thread.classId}:${thread.threadId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/discussions', {
              headers,
              signal,
              params: {
                path: { classId: thread.classId },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { signal },
      ),
  );
  const current = discussions.data?.items.find(
    (item) => item.threadId === thread.threadId,
  );
  return (
    <Panel title="Discussion controls">
      <QueryState
        loading={discussions.loading ? 'Loading discussion state.' : undefined}
        error={errorMessage(discussions.error)}
        onRetry={() => void discussions.refetch()}
      >
        {current?.canManage ? (
          <OperationForm
            key={current.headEventId}
            fields={[]}
            submitLabel={
              current.locked ? 'Unlock discussion' : 'Lock discussion'
            }
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/classes/{classId}/discussions/{threadId}/lock',
                  {
                    headers,
                    params: {
                      path: {
                        classId: thread.classId,
                        threadId: thread.threadId,
                      },
                    },
                    body: {
                      locked: !current.locked,
                      expectedHead: current.headEventId,
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  },
                ),
              )
            }
            onSuccess={() => {
              void discussions.refetch();
              onRefresh();
            }}
          />
        ) : (
          <p>There is nothing you can change about this discussion.</p>
        )}
      </QueryState>
    </Panel>
  );
}

function ThreadHistory({
  thread,
  refreshInbox,
  title,
  live = false,
  allowPost = true,
}: {
  thread: Thread;
  refreshInbox: () => void;
  title?: string;
  live?: boolean;
  allowPost?: boolean;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const threadId = thread.threadId;
  const history = useSdkQuery(
    `${scopeKey}:communication-history:${threadId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/me/communication-threads/{threadId}/messages',
              {
                headers,
                signal,
                params: {
                  path: { threadId },
                  query: { limit: 50, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal },
      ),
  );
  useConversationPolling(live && thread.state === 'open', history);
  function refresh() {
    void history.refetch();
    refreshInbox();
  }
  return (
    <div className="page-stack">
      {thread.guardiansCanRead ? (
        <Notice tone="info">{guardiansCanReadText}</Notice>
      ) : null}
      <QueryState
        loading={
          history.loading && !history.data ? 'Loading conversation.' : undefined
        }
        error={errorMessage(history.error)}
        onRetry={() => void history.refetch()}
      >
        {history.data ? (
          <MessageThreadPanel
            title={title ?? thread.subject}
            description={`${threadLabels[thread.threadKind]} · ${thread.state}`}
            messages={history.data.items.map((message) => ({
              id: message.messageId,
              authorName: message.authorName,
              isOwn: message.isOwn,
              body: message.body,
              sentAt: message.sentAt,
              hidden: message.hidden,
              unread: message.unread,
              replyToId: message.replyToId,
            }))}
            complete={history.data.complete}
            allowReplies
            {...(thread.canPost && allowPost
              ? {
                  onPost: async (
                    body: string,
                    idempotencyKey: string,
                    replyToId?: string,
                  ) =>
                    unwrap(
                      await client.POST(
                        '/api/v1/me/communication-threads/{threadId}/messages',
                        {
                          headers,
                          params: { path: { threadId } },
                          body: {
                            body,
                            idempotencyKey,
                            ...(replyToId ? { replyToId } : {}),
                          },
                        },
                      ),
                    ),
                }
              : {})}
            onRead={async (messageId) =>
              unwrap(
                await client.POST(
                  '/api/v1/me/communication-threads/{threadId}/messages/{messageId}/read',
                  {
                    headers,
                    params: { path: { threadId, messageId } },
                  },
                ),
              )
            }
            {...(thread.canModerate
              ? {
                  onHide: async (
                    messageId: string,
                    reason: string,
                    idempotencyKey: string,
                  ) =>
                    unwrap(
                      await client.POST(
                        '/api/v1/me/communication-threads/{threadId}/messages/{messageId}/moderation',
                        {
                          headers,
                          params: { path: { threadId, messageId } },
                          body: { reason, idempotencyKey },
                        },
                      ),
                    ),
                }
              : {})}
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
            onRefresh={refresh}
          />
        ) : null}
      </QueryState>
      {thread.threadKind === 'private' && !thread.classId ? (
        <PrivateThreadControls threadId={threadId} onChanged={refresh} />
      ) : null}
      {thread.canModerate &&
      thread.classId &&
      (thread.threadKind === 'class_discussion' ||
        thread.threadKind === 'lesson_discussion') ? (
        <DiscussionLifecycle
          thread={{ ...thread, classId: thread.classId }}
          onRefresh={refresh}
        />
      ) : null}
    </div>
  );
}

function useConversationPolling(
  enabled: boolean,
  query: { loading: boolean; error: unknown; refetch: () => Promise<void> },
) {
  const { loading, error, refetch } = query;
  useEffect(() => {
    if (!enabled || loading) return;
    let timer: number | undefined;
    function schedule() {
      if (timer !== undefined) window.clearTimeout(timer);
      if (!navigator.onLine) return;
      const delay = error || document.hidden ? 15000 : 3000;
      timer = window.setTimeout(() => void refetch(), delay);
    }
    function resume() {
      if (!document.hidden && navigator.onLine) {
        if (timer !== undefined) window.clearTimeout(timer);
        void refetch();
      } else {
        schedule();
      }
    }
    schedule();
    window.addEventListener('online', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      window.removeEventListener('online', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [enabled, loading, error, refetch]);
}

function useInternalInbox(sessionRunId?: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:internal-inbox:${sessionRunId ?? 'all'}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/me/communication-threads', {
              headers,
              signal,
              params: {
                query: {
                  limit: 50,
                  ...(cursor ? { cursor } : {}),
                  ...(sessionRunId ? { sessionRunId } : {}),
                },
              },
            }),
          ),
        { signal },
      ),
  );
}

export function StudyGroupConversation({
  classId,
  groupId,
}: {
  classId: string;
  groupId: string;
}) {
  const { scopeKey } = useSession();
  const inbox = useInternalInbox();
  const thread = inbox.data?.items.find(
    (item) =>
      item.classId === classId &&
      item.studyGroupId === groupId &&
      item.threadKind === 'study_group',
  );
  return (
    <QueryState
      loading={inbox.loading ? 'Loading group conversation.' : undefined}
      error={errorMessage(inbox.error)}
      onRetry={() => void inbox.refetch()}
    >
      {thread ? (
        <ThreadHistory
          key={`${scopeKey}:${thread.threadId}`}
          thread={thread}
          title="Discussion"
          refreshInbox={() => void inbox.refetch()}
        />
      ) : inbox.data ? (
        <Panel title="Discussion">
          <Notice tone="info">
            {inbox.data.complete
              ? 'There is no group conversation yet.'
              : 'The conversation list is incomplete. Refresh to try again.'}
          </Notice>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void inbox.refetch()}
          >
            Refresh conversations
          </Button>
        </Panel>
      ) : null}
    </QueryState>
  );
}

function AuthorizedSessionConversation({
  runId,
  live,
}: {
  runId: string;
  live: boolean;
}) {
  const { scopeKey } = useSession();
  const inbox = useInternalInbox(runId);
  useConversationPolling(live, inbox);
  const thread = inbox.data?.items.find(
    (item) => item.threadKind === 'session_chat' && item.sessionRunId === runId,
  );
  return (
    <QueryState
      loading={
        inbox.loading && !inbox.data ? 'Loading classroom chat.' : undefined
      }
      error={errorMessage(inbox.error)}
      onRetry={() => void inbox.refetch()}
    >
      {thread ? (
        <ThreadHistory
          key={`${scopeKey}:${thread.threadId}`}
          thread={thread}
          title="Classroom chat"
          live={live}
          allowPost={live}
          refreshInbox={() => void inbox.refetch()}
        />
      ) : inbox.data ? (
        <Panel title="Classroom chat">
          <Notice tone="info">
            Chat opens once you join the classroom.
            {inbox.data.complete ? '' : ' The conversation list is incomplete.'}
          </Notice>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void inbox.refetch()}
          >
            Refresh classroom chat
          </Button>
        </Panel>
      ) : null}
    </QueryState>
  );
}

export function SessionConversation({
  runId,
  live,
}: {
  runId: string;
  live: boolean;
}) {
  const { scopeKey, session } = useSession();
  if (!isPersonalContext(session) || !session?.workspace.organizationId) {
    return null;
  }
  return (
    <AuthorizedSessionConversation
      key={`${scopeKey}:${runId}:${live}`}
      runId={runId}
      live={live}
    />
  );
}

function AuthorizedMessages({
  organizationId,
  classId,
  threadId,
  personId,
}: {
  classId?: string;
  threadId?: string;
  personId?: string;
  /** Absent for a learner or guardian without a staff role. */
  organizationId?: string;
}) {
  const navigate = useGuardedNavigate();
  const { scopeKey, session } = useSession();
  // A linked thread opens only if the authorized inbox returns it.
  const [selectedId, setSelectedId] = useState(threadId ?? '');
  // People opens Messages with someone chosen; New message starts empty.
  const [composing, setComposing] = useState(Boolean(personId));
  const inbox = useInternalInbox();
  const threads = (inbox.data?.items ?? [])
    .filter((thread) => !classId || thread.classId === classId)
    .sort(
      (a, b) =>
        (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? '') ||
        a.threadId.localeCompare(b.threadId),
    );
  const selected = threads.find((thread) => thread.threadId === selectedId);
  const canCreateDiscussion = session?.workspace.roles.some((role) =>
    /teacher|instructor|educator/i.test(role),
  );
  function onCreated(threadId: string) {
    setSelectedId(threadId);
    setComposing(false);
    void inbox.refetch();
  }
  const composer = classId ? (
    <PrivateComposer
      key={`${scopeKey}:${classId}:${personId ?? ''}:private`}
      classId={classId}
      {...(personId ? { personId } : {})}
      onCreated={onCreated}
    />
  ) : null;
  return (
    <div className="page-stack">
      {!classId && organizationId ? (
        <ReportedMessages organizationId={organizationId} />
      ) : null}
      {classId && personId && !selected ? composer : null}
      {!classId && composing ? (
        <PrivateMessageComposer
          key={`${scopeKey}:new-message`}
          {...(personId ? { personId } : {})}
          onCreated={onCreated}
          onCancel={() => setComposing(false)}
        />
      ) : null}
      <Panel
        title="Conversations"
        description="Your messages and class discussions."
        actions={
          <Inline wrap>
            {/* People is open to everyone, in their menu or not. */}
            <Button variant="outline" onClick={() => navigate('/people')}>
              People
            </Button>
            {classId || composing ? null : (
              <Button onClick={() => setComposing(true)}>New message</Button>
            )}
          </Inline>
        }
      >
        <QueryState
          loading={inbox.loading ? 'Loading conversations.' : undefined}
          error={errorMessage(inbox.error)}
          onRetry={() => void inbox.refetch()}
        >
          {inbox.data && !inbox.data.complete ? (
            <Notice tone="info">
              Only part of the conversation list was loaded.
            </Notice>
          ) : null}
          {threads.length ? (
            <ul className="workspace-list">
              {threads.map((thread) => (
                <li key={thread.threadId}>
                  <Button
                    type="button"
                    variant={
                      thread.threadId === selectedId
                        ? 'outline-selected'
                        : 'outline'
                    }
                    onClick={() => setSelectedId(thread.threadId)}
                  >
                    {thread.subject}
                  </Button>
                  <span>
                    {threadLabels[thread.threadKind]} ·{' '}
                    {dateTime(thread.lastMessageAt)}
                  </span>
                  <StatusBadge>{thread.state}</StatusBadge>
                  {thread.unreadCount ? (
                    <StatusBadge>{thread.unreadCount} unread</StatusBadge>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : inbox.data ? (
            <EmptyState title="No conversations" />
          ) : null}
        </QueryState>
      </Panel>
      {selected ? (
        <ThreadHistory
          key={`${scopeKey}:${selected.threadId}`}
          thread={selected}
          refreshInbox={() => void inbox.refetch()}
        />
      ) : null}
      {classId ? (
        <>
          {personId ? null : composer}
          {canCreateDiscussion ? (
            <DiscussionComposer
              key={`${scopeKey}:${classId}:discussion`}
              classId={classId}
              onCreated={onCreated}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export function InternalMessagesPanel({
  classId,
  threadId,
  personId,
}: {
  classId?: string;
  threadId?: string;
  /** Someone already chosen in People to write to. */
  personId?: string;
}) {
  const { scopeKey, session } = useSession();
  if (!canUseMessages(session)) {
    return (
      <Notice tone="info">
        Switch back to your own account to read and send messages. A
        child&apos;s messages with staff are on their page in My Family.
      </Notice>
    );
  }
  return (
    <AuthorizedMessages
      key={`${scopeKey}:${classId ?? 'all'}:${threadId ?? ''}:${personId ?? ''}`}
      {...(session?.workspace.organizationId
        ? { organizationId: session.workspace.organizationId }
        : {})}
      {...(classId ? { classId } : {})}
      {...(threadId ? { threadId } : {})}
      {...(personId ? { personId } : {})}
    />
  );
}
