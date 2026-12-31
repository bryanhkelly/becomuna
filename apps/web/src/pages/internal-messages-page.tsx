import { Button } from '@becomuna/brentwood';
import {
  MessagesPage,
  type MessageChannel,
  type MessagePane,
  type MessageRow,
  type MessagesPageProps,
} from '@becomuna/brentwood/pages';
import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useCompose } from '../components/messages/use-compose.js';
import { useConversation } from '../components/messages/use-conversation.js';
import { useDetails } from '../components/messages/use-details.js';
import { useFamily } from '../components/messages/use-family.js';
import { useSafety } from '../components/messages/use-safety.js';
import { ReportedMessages } from '../components/private-messages.js';
import { useSafetyAlertPlaces } from '../components/safety-alerts.js';
import { useGuardedNavigate } from '../components/unsaved-changes-guard.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { formatDateTime } from '../lib/format.js';
import {
  classTone,
  dayGroup,
  defined,
  inMailbox,
  isDiscussion,
  isUnread,
  readMailbox,
  shortTime,
  sortedThreads,
  threadMatches,
  threadRow,
  type Mailbox,
  type MessageAnnouncement,
  type MessageThread,
} from '../lib/messages.js';
import { readMessageRecord } from '../lib/message-records.js';
import { canUseMessages } from '../lib/private-messages.js';
import { useSession } from '../lib/session.js';
import {
  useClassPeople,
  useMessageAnnouncements,
  useMessageClasses,
  useMessageInbox,
  useMessagePolling,
} from '../lib/use-messages.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

const titles: Record<Mailbox, string> = {
  inbox: 'Inbox',
  unread: 'Unread',
  'follow-up': 'Follow up',
  sent: 'Sent',
  announcements: 'Announcements',
  safety: 'Safety',
};
const emptyCopy: Record<Mailbox, { title: string; description?: string }> = {
  inbox: {
    title: 'You are all caught up',
    description: 'New messages will appear here.',
  },
  unread: { title: 'Nothing unread' },
  'follow-up': {
    title: 'Nothing to follow up',
    description: 'Use the flag on a conversation to keep it here.',
  },
  sent: { title: 'You have not sent anything yet' },
  announcements: { title: 'No announcements' },
  safety: { title: 'No alerts are waiting' },
};

function AuthorizedMessages() {
  const [params, setParams] = useSearchParams();
  const navigate = useGuardedNavigate();
  const { client, headers, session } = useScopedSdk();
  const inbox = useMessageInbox();
  const classList = useMessageClasses();
  const announcements = useMessageAnnouncements();
  const places = useSafetyAlertPlaces();
  useMessagePolling(inbox);
  const threads = inbox.data?.items ?? [];
  const classes = classList.data ?? [];
  const notices = announcements.data?.items ?? [];
  const threadId = params.get('thread') ?? undefined;
  const alertId = params.get('alert') ?? undefined;
  const announcementId = params.get('announcement') ?? undefined;
  const query = params.get('search') ?? '';
  const childId = params.get('child') ?? undefined;
  // A child's conversation is read as their guardian, never from the inbox.
  const thread = childId
    ? undefined
    : threads.find((item) => item.threadId === threadId);
  const linkedClass = childId
    ? undefined
    : (params.get('classId') ?? undefined);
  // A private message linked with its class opens in the inbox, not the channel.
  const classId = thread && !isDiscussion(thread) ? undefined : linkedClass;
  const course = classes.find((item) => item.classId === classId);
  const requestedBox = params.get('box');
  const safety = useSafety(alertId, requestedBox === 'safety');
  const box = readMailbox(requestedBox, safety.team);

  /** Every step is an address, so Back and shared links work. */
  const go = (next: Record<string, string | undefined>) => {
    const entries: [string, string][] = [];
    for (const [key, value] of Object.entries(next))
      if (value) entries.push([key, value]);
    setParams(entries);
  };
  const place = childId
    ? { child: childId, search: query || undefined }
    : classId
      ? { classId, tab: params.get('tab') ?? undefined }
      : { box: box === 'inbox' ? undefined : box, search: query || undefined };
  const openThread = (item: MessageThread) =>
    go({
      ...(isDiscussion(item) && item.classId && classId === item.classId
        ? { classId: item.classId }
        : classId
          ? {}
          : place),
      thread: item.threadId,
    });
  const refresh = inbox.refetch;
  const search = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set('search', value);
    else next.delete('search');
    setParams(next, { replace: true });
  };
  const family = useFamily({
    childId,
    threadId,
    search: query,
    onSearch: search,
  });

  // A safety report is about someone in a class the reader teaches.
  const teaches = classes.filter((item) => item.teaches);
  const taughtPeople = useClassPeople(
    teaches.map((item) => item.classId),
    Boolean(thread),
  );
  const details = useDetails({
    classes,
    threads,
    onOpenThread: openThread,
    onOpenClass: (id) => go({ classId: id }),
    onWrite: (personId) => go({ ...place, person: personId }),
  });
  const onConcern = (personId: string) => {
    const found = teaches.find((item) =>
      taughtPeople.data
        ?.get(item.classId)
        ?.some((entry) => entry.personId === personId && entry.directAllowed),
    );
    return found
      ? () =>
          navigate(
            `/teaching/classes/${encodeURIComponent(found.classId)}/support/${encodeURIComponent(personId)}`,
          )
      : undefined;
  };
  const tagFor = (id: string | null, title: string | null) =>
    id && title
      ? defined({
          label: title,
          tone: classTone(classes, id),
          onOpen: classes.some((item) => item.classId === id)
            ? () => details.openClass(id)
            : undefined,
        })
      : undefined;

  const composing = params.has('person') || params.has('new');
  const withoutCompose = () => {
    const next = new URLSearchParams(params);
    next.delete('person');
    next.delete('new');
    next.delete('about');
    return next;
  };
  const compose = useCompose({
    open: composing,
    personId: params.get('person') ?? undefined,
    classId: linkedClass,
    classes,
    about: readMessageRecord(params.get('about')),
    onRemoveAbout: () => {
      const next = new URLSearchParams(params);
      next.delete('about');
      setParams(next, { replace: true });
    },
    onClose: () => setParams(withoutCompose()),
    onSent: (sentId, recipient) => {
      void refresh();
      setParams(
        recipient.kind === 'class'
          ? { classId: recipient.classId, thread: sentId }
          : { box: 'sent', thread: sentId },
      );
    },
  });

  const readAnnouncements = (items: readonly MessageAnnouncement[]) => {
    const due = items.flatMap((item) =>
      item.unread && item.notificationId ? [item.notificationId] : [],
    );
    if (!due.length) return;
    void Promise.all(
      due.map((notificationId) =>
        client.POST('/api/v1/me/notifications/{notificationId}/read', {
          headers,
          params: { path: { notificationId } },
        }),
      ),
    ).then(announcements.refetch);
  };
  const tab =
    params.get('tab') === 'announcements' ? 'announcements' : 'discussion';
  const classNotices = notices.filter((item) => item.classId === classId);
  // Seeing an announcement reads it, once each.
  const seen = useRef(new Set<string>());
  const inView = classId
    ? tab === 'announcements'
      ? classNotices
      : []
    : notices.filter((item) => item.announcementId === announcementId);
  useEffect(() => {
    const fresh = inView.filter(
      (item) => item.unread && !seen.current.has(item.announcementId),
    );
    if (!fresh.length) return;
    for (const item of fresh) seen.current.add(item.announcementId);
    readAnnouncements(fresh);
  });

  const posts = sortedThreads(
    threads.filter((item) => item.classId === classId && isDiscussion(item)),
    'inbox',
  );
  const listFailure = (error: unknown) => ({
    kind: 'error' as const,
    message: requestErrorMessage(error, 'Your messages could not be loaded.'),
  });
  const channel: MessageChannel | undefined = classId
    ? course || classList.data === undefined
      ? defined({
          title: course?.title ?? 'Class',
          onOpenClass: course
            ? () => details.openClass(course.classId)
            : undefined,
          tabs: [
            { id: 'discussion', label: 'Discussion' },
            { id: 'announcements', label: 'Announcements' },
          ],
          activeTab: tab,
          onTabChange: (id: string) =>
            go({ classId, tab: id === 'announcements' ? id : undefined }),
          posts:
            tab === 'announcements'
              ? announcements.data
                ? {
                    kind: 'ready' as const,
                    value: classNotices.map((item) =>
                      defined({
                        id: item.announcementId,
                        author: item.authorName,
                        time: formatDateTime(item.publishedAt),
                        title: item.title,
                        body: item.body,
                        unread: item.unread,
                        onOpenAuthor: item.isOwn
                          ? undefined
                          : () =>
                              details.openPerson(
                                item.authorPersonId,
                                item.authorName,
                              ),
                      }),
                    ),
                  }
                : announcements.error
                  ? listFailure(announcements.error)
                  : { kind: 'loading' as const }
              : inbox.data
                ? {
                    kind: 'ready' as const,
                    value: posts.map((item) => {
                      const replies = Math.max(0, item.messageCount - 1);
                      return defined({
                        id: item.threadId,
                        author: item.firstMessage?.authorName ?? 'Class',
                        onOpenAuthor: details.personOf(item),
                        time: item.firstMessage
                          ? formatDateTime(item.firstMessage.sentAt)
                          : 'No messages yet',
                        title: item.subject,
                        body: item.firstMessage?.body ?? '',
                        unread: isUnread(item),
                        status:
                          item.state === 'open'
                            ? undefined
                            : {
                                label:
                                  item.state === 'locked' ? 'Locked' : 'Ended',
                                tone: 'neutral' as const,
                              },
                        open: {
                          label: replies
                            ? `${replies} ${replies === 1 ? 'reply' : 'replies'}`
                            : item.canPost
                              ? 'Reply in thread'
                              : 'Open thread',
                          onSelect: () =>
                            go({ classId, thread: item.threadId }),
                        },
                      });
                    }),
                  }
                : inbox.error
                  ? listFailure(inbox.error)
                  : { kind: 'loading' as const },
          onRetry: () =>
            void (tab === 'announcements'
              ? announcements.refetch()
              : inbox.refetch()),
          empty: {
            title: 'Nothing posted yet',
            description: 'New posts for this class will appear here.',
          },
          actions:
            course?.teaches && tab === 'announcements' ? (
              <Button
                variant="outline"
                onClick={() =>
                  navigate(
                    `/classes/${encodeURIComponent(course.classId)}/announcements`,
                  )
                }
              >
                Manage announcements
              </Button>
            ) : undefined,
        })
      : undefined
    : undefined;
  // A class the reader follows for someone else has no channel here, only the
  // messages about it.
  const scoped = classId && !channel ? classId : undefined;
  const shownBox: Mailbox = classId ? 'inbox' : box;
  const announcementRow = (item: MessageAnnouncement): MessageRow =>
    defined({
      id: item.announcementId,
      name: item.authorName,
      onOpenPerson: item.isOwn
        ? undefined
        : () => details.openPerson(item.authorPersonId, item.authorName),
      subject: item.title,
      preview: item.body,
      time: shortTime(item.publishedAt),
      dateLabel: dayGroup(item.publishedAt),
      unread: item.unread,
      classTag: tagFor(item.classId, item.placeName),
      kindLabel: item.classId ? 'Announcement' : item.placeName,
    });
  const visible = sortedThreads(
    threads.filter(
      (item) =>
        (scoped
          ? item.classId === scoped
          : inMailbox(item, shownBox) ||
            // Reading a message does not pull it out from under the reader.
            (shownBox === 'unread' && item.threadId === threadId)) &&
        threadMatches(item, query),
    ),
    shownBox,
  );
  const words = query.trim().toLocaleLowerCase();
  const list: MessagesPageProps['list'] = childId
    ? family.list
    : shownBox === 'safety'
      ? {
          title: 'Safety',
          description: 'Only the safeguarding team can see this.',
          footnote:
            'Names and details stay hidden until you open an alert. Reports from staff are in Safeguarding.',
          rows: safety.rows,
          onRetry: () => void safety.refetch(),
          empty: emptyCopy.safety,
        }
      : defined({
          title: scoped ? 'Messages about this class' : titles[shownBox],
          rows:
            shownBox === 'announcements'
              ? announcements.data
                ? {
                    kind: 'ready' as const,
                    value: notices
                      .filter((item) =>
                        [item.authorName, item.placeName, item.title]
                          .join(' ')
                          .toLocaleLowerCase()
                          .includes(words),
                      )
                      .map(announcementRow),
                  }
                : announcements.error
                  ? listFailure(announcements.error)
                  : { kind: 'loading' as const }
              : inbox.data
                ? {
                    kind: 'ready' as const,
                    value: visible.map((item) =>
                      threadRow(
                        item,
                        shownBox,
                        defined({
                          classTag: tagFor(item.classId, item.classTitle),
                          onOpenPerson: details.personOf(item),
                        }),
                      ),
                    ),
                  }
                : inbox.error
                  ? listFailure(inbox.error)
                  : { kind: 'loading' as const },
          onRetry: () =>
            void (shownBox === 'announcements'
              ? announcements.refetch()
              : inbox.refetch()),
          footnote:
            shownBox === 'announcements'
              ? announcements.data && !announcements.data.complete
                ? 'Only the most recent announcements are shown.'
                : undefined
              : inbox.data && !inbox.data.complete
                ? 'Only part of the conversation list was loaded.'
                : undefined,
          empty: words
            ? {
                title: 'No matches',
                description: 'Try a name, a class or a word from the subject.',
              }
            : emptyCopy[shownBox],
          search: {
            value: query,
            onQueryChange: search,
          },
        });

  const announcement = notices.find(
    (item) => item.announcementId === announcementId,
  );
  const selected = childId
    ? threadId
    : shownBox === 'safety'
      ? alertId
      : shownBox === 'announcements'
        ? announcementId
        : threadId;
  const unavailable: MessagePane = !selected
    ? { kind: 'none' }
    : shownBox === 'announcements'
      ? announcements.error && !announcements.data
        ? listFailure(announcements.error)
        : announcements.data && !announcements.loading
          ? {
              kind: 'restricted',
              message: 'This announcement was withdrawn or is not for you.',
            }
          : { kind: 'loading' }
      : inbox.error && !inbox.data
        ? listFailure(inbox.error)
        : inbox.data && !inbox.loading
          ? {
              kind: 'restricted',
              message: 'This conversation is not available to you.',
            }
          : { kind: 'loading' };
  const simplePane: MessagePane = childId
    ? family.pane()
    : shownBox === 'safety'
      ? safety.pane()
      : shownBox === 'announcements'
        ? announcement
          ? defined({
              kind: 'conversation' as const,
              id: announcement.announcementId,
              title: announcement.title,
              classTag: tagFor(announcement.classId, announcement.placeName),
              kindLabel: announcement.classId
                ? 'Announcement'
                : announcement.placeName,
              messages: [
                defined({
                  id: announcement.announcementId,
                  author: announcement.authorName,
                  body: announcement.body,
                  timeLabel: formatDateTime(announcement.publishedAt),
                  own: announcement.isOwn,
                  onOpenAuthor: announcement.isOwn
                    ? undefined
                    : () =>
                        details.openPerson(
                          announcement.authorPersonId,
                          announcement.authorName,
                        ),
                }),
              ],
              readOnlyReason: announcement.classId
                ? 'Announcements go to everyone in the class. Nobody can reply to them here.'
                : `This announcement is from ${announcement.placeName}. Nobody can reply to it here.`,
            })
          : unavailable
        : unavailable;
  const conversation = useConversation({
    thread:
      shownBox === 'safety' || shownBox === 'announcements'
        ? undefined
        : thread,
    besideFeed: Boolean(channel),
    classTag: thread ? tagFor(thread.classId, thread.classTitle) : undefined,
    onOpenPerson: details.openPerson,
    onConcern: teaches.length ? onConcern : undefined,
    onClose: () => go(place),
    refresh,
  });
  const boxes: MessagesPageProps['mailboxes'] = [
    ...(safety.team
      ? [
          {
            id: 'safety',
            label: titles.safety,
            icon: 'security' as const,
            count: safety.waiting,
            urgent: safety.waiting > 0,
            featured: true,
          },
        ]
      : []),
    {
      id: 'inbox',
      label: titles.inbox,
      icon: 'communication',
      count: threads.filter(
        (item) => inMailbox(item, 'inbox') && isUnread(item),
      ).length,
    },
    { id: 'unread', label: titles.unread, icon: 'notifications' },
    {
      id: 'follow-up',
      label: titles['follow-up'],
      icon: 'milestone',
      count: threads.filter((item) => item.followUp).length,
    },
    { id: 'sent', label: titles.sent, icon: 'send' },
    {
      id: 'announcements',
      label: titles.announcements,
      icon: 'document',
      count: notices.filter((item) => item.unread).length,
    },
  ];
  const organizationId = session?.workspace.organizationId;
  return (
    <MessagesPage
      {...defined({
        frameId: 'main-content',
        mailboxes: boxes,
        classes: classes.map((item) => ({
          id: item.classId,
          label: item.title,
          tone: classTone(classes, item.classId),
          unread:
            threads.filter(
              (entry) =>
                entry.classId === item.classId &&
                isDiscussion(entry) &&
                isUnread(entry),
            ).length +
            notices.filter(
              (entry) => entry.classId === item.classId && entry.unread,
            ).length,
        })),
        family: family.family.length ? family.family : undefined,
        view: childId ?? (channel && classId ? classId : scoped ? '' : box),
        onViewChange: (id: string) =>
          go(
            classes.some((item) => item.classId === id)
              ? { classId: id }
              : family.family.some((item) => item.id === id)
                ? { child: id }
                : { box: id === 'inbox' ? undefined : id },
          ),
        onCompose: () => {
          const next = new URLSearchParams(params);
          next.set('new', '1');
          setParams(next);
        },
        // People is open to everyone, in their menu or not.
        links: [
          {
            id: 'people',
            label: 'People',
            icon: 'people' as const,
            onSelect: () => navigate('/people'),
          },
        ],
        help: places.data?.length
          ? { label: 'Get help', onSelect: () => navigate('/learning/support') }
          : undefined,
        list,
        channel,
        selected: selected ?? '',
        onSelect: (id: string) =>
          go({
            ...place,
            ...(childId
              ? { thread: id }
              : shownBox === 'safety'
                ? { alert: id }
                : shownBox === 'announcements'
                  ? { announcement: id }
                  : { thread: id }),
          }),
        onBack: () => go(place),
        mobileMode: selected ? ('detail' as const) : ('list' as const),
        pane: conversation.pane ?? simplePane,
        onRetryPane: () =>
          void (childId
            ? family.retryPane()
            : shownBox === 'safety'
              ? safety.refetchPane()
              : thread
                ? conversation.retry()
                : inbox.refetch()),
        details: details.details(),
        compose,
        notices:
          !classId && !childId && organizationId ? (
            <ReportedMessages organizationId={organizationId} />
          ) : undefined,
      })}
    />
  );
}

export function InternalMessagesPage() {
  const { scopeKey, session } = useSession();
  if (!canUseMessages(session))
    return (
      <MessagesPage
        frameId="main-content"
        mailboxes={[]}
        classes={[]}
        view=""
        onViewChange={() => undefined}
        list={{
          title: 'Inbox',
          rows: {
            kind: 'restricted',
            message:
              "Switch back to your own account to read and send messages. A child's messages with staff are there too, under Your children.",
          },
          empty: emptyCopy.inbox,
        }}
        selected=""
        onSelect={() => undefined}
        onBack={() => undefined}
        mobileMode="list"
        pane={{ kind: 'none' }}
      />
    );
  return <AuthorizedMessages key={scopeKey} />;
}
