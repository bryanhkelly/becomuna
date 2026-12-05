import {
  Button,
  EmptyState,
  QueryState,
  StatusBadge,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { MessageThreadPanel } from './message-thread-panel.js';
import { formText, OperationForm } from './operation-form.js';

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
  return value ? new Date(value).toLocaleString() : 'No messages yet';
}

function PrivateComposer({
  classId,
  onCreated,
}: {
  classId: string;
  onCreated: (threadId: string) => void;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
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
  const choices = (contacts.data?.items ?? []).flatMap((contact) => [
    ...(contact.directAllowed
      ? [
          {
            value: contact.personId,
            label: contact.displayName,
            personId: contact.personId,
            guardianAuthorityId: undefined,
          },
        ]
      : []),
    ...contact.guardianContexts.map((relationship) => ({
      value: `${contact.personId}:${relationship.guardianAuthorityId}`,
      label: `${contact.displayName} (regarding ${relationship.dependentName})`,
      personId: contact.personId,
      guardianAuthorityId: relationship.guardianAuthorityId,
    })),
  ]);
  return (
    <WorkspacePanel
      title="New private message"
      description="Choose a current authorized relationship. A guardian conversation is separate from a learner's private messages."
    >
      <QueryState
        loading={contacts.loading ? 'Loading authorized contacts.' : undefined}
        error={errorMessage(contacts.error)}
        onRetry={() => void contacts.refetch()}
      >
        {contacts.data && !contacts.data.complete ? (
          <WorkspaceNotice tone="info">
            Only part of the authorized contact list was loaded.
          </WorkspaceNotice>
        ) : null}
        {choices.length ? (
          <OperationForm
            key={revision}
            fields={[
              {
                name: 'recipient',
                label: 'Recipient',
                type: 'select',
                required: true,
                options: choices,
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
              if (!recipient)
                throw new Error('Choose an authorized recipient.');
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
            title="No authorized contacts"
            description="Current Class relationships determine who you can contact."
          />
        ) : null}
      </QueryState>
    </WorkspacePanel>
  );
}

function DiscussionComposer({
  classId,
  onCreated,
}: {
  classId: string;
  onCreated: (threadId: string) => void;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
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
          label: `${item.unitTitle} / ${item.lessonTitle}`,
        },
      ]),
    ).values(),
  );
  return (
    <WorkspacePanel
      title="Start a discussion"
      description="Create a Class-wide or pinned lesson discussion for authorized participants."
    >
      {curriculum.error ? (
        <WorkspaceNotice tone="info">
          Lesson choices are unavailable. A Class-wide discussion is still
          possible.
        </WorkspaceNotice>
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
    </WorkspacePanel>
  );
}

function DiscussionLifecycle({
  thread,
  onRefresh,
}: {
  thread: Thread;
  onRefresh: () => void;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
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
    <WorkspacePanel title="Discussion controls">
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
          <p>No authorized discussion lifecycle action is available.</p>
        )}
      </QueryState>
    </WorkspacePanel>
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
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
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
      <QueryState
        loading={
          history.loading && !history.data
            ? 'Loading authorized conversation.'
            : undefined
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
            onRefresh={refresh}
          />
        ) : null}
      </QueryState>
      {thread.canModerate &&
      (thread.threadKind === 'class_discussion' ||
        thread.threadKind === 'lesson_discussion') ? (
        <DiscussionLifecycle thread={thread} onRefresh={refresh} />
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
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  return useSdkQuery(`${scopeKey}:internal-inbox:${sessionRunId ?? 'all'}`, (signal) =>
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
        <WorkspacePanel title="Discussion">
          <WorkspaceNotice tone="info">
            {inbox.data.complete
              ? 'No authorized group conversation is available.'
              : 'The conversation list is incomplete. Refresh to try again.'}
          </WorkspaceNotice>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void inbox.refetch()}
          >
            Refresh conversations
          </Button>
        </WorkspacePanel>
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
        <WorkspacePanel title="Classroom chat">
          <WorkspaceNotice tone="info">
            Chat becomes available after an authorized classroom connection.
            {inbox.data.complete
              ? ''
              : ' The conversation list is incomplete.'}
          </WorkspaceNotice>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void inbox.refetch()}
          >
            Refresh classroom chat
          </Button>
        </WorkspacePanel>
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

function AuthorizedMessages({ classId }: { classId?: string }) {
  const { scopeKey, session } = useSession();
  const [selectedId, setSelectedId] = useState('');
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
    void inbox.refetch();
  }
  return (
    <div className="page-stack">
      {!classId ? (
        <WorkspaceNotice tone="info">
          To start a new conversation, open an authorized Class from your
          learning, teaching, registrar, or family workspace.{' '}
          <Link to="/classes">Classes</Link>
        </WorkspaceNotice>
      ) : null}
      <WorkspacePanel
        title="Conversations"
        description="Internal messages and discussions only; external outreach campaigns are separate."
      >
        <QueryState
          loading={inbox.loading ? 'Loading conversations.' : undefined}
          error={errorMessage(inbox.error)}
          onRetry={() => void inbox.refetch()}
        >
          {inbox.data && !inbox.data.complete ? (
            <WorkspaceNotice tone="info">
              Only part of the conversation list was loaded.
            </WorkspaceNotice>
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
      </WorkspacePanel>
      {selected ? (
        <ThreadHistory
          key={`${scopeKey}:${selected.threadId}`}
          thread={selected}
          refreshInbox={() => void inbox.refetch()}
        />
      ) : null}
      {classId ? (
        <>
          <PrivateComposer
            key={`${scopeKey}:${classId}:private`}
            classId={classId}
            onCreated={onCreated}
          />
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

export function InternalMessagesPanel({ classId }: { classId?: string }) {
  const { scopeKey, session } = useSession();
  if (!isPersonalContext(session) || !session?.workspace.organizationId) {
    return (
      <WorkspaceNotice tone="info">
        Select your own identity and an authorized organization workspace to
        read and send messages. Represented learner contexts cannot access
        private correspondence.
      </WorkspaceNotice>
    );
  }
  return (
    <AuthorizedMessages
      key={`${scopeKey}:${classId ?? 'all'}`}
      {...(classId ? { classId } : {})}
    />
  );
}
