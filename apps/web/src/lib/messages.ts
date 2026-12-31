import type { paths } from '@becomuna/sdk';
import type { MessageClassTone, MessageRow } from '@becomuna/brentwood/pages';
import { formatDate, formatDateTime } from './format.js';

type Items<Path extends keyof paths> = paths[Path] extends {
  get: {
    responses: {
      200: { content: { 'application/json': { items: (infer Item)[] } } };
    };
  };
}
  ? Item
  : never;

export type MessageThread = Items<'/api/v1/me/communication-threads'>;
export type ThreadMessage =
  Items<'/api/v1/me/communication-threads/{threadId}/messages'>;
export type MessageClass = Items<'/api/v1/me/message-classes'>;
type ClassAnnouncement = Items<'/api/v1/me/class-announcements'>;
type OrganizationAnnouncement = Items<'/api/v1/me/organization-announcements'>;

/** An announcement of a class, or of an organization, a site or a program. */
export type MessageAnnouncement = Omit<
  ClassAnnouncement,
  'classId' | 'classTitle'
> & {
  /** Set for a class announcement. */
  classId: string | null;
  /** The class, or the place an organization's announcement was for. */
  placeName: string;
};

/** Both kinds in one list, the newest first. */
export function mergeAnnouncements(
  classes: readonly ClassAnnouncement[],
  organizations: readonly OrganizationAnnouncement[],
): MessageAnnouncement[] {
  return [
    ...classes.map(({ classTitle, ...item }) => ({
      ...item,
      placeName: classTitle,
    })),
    ...organizations.map(({ organizationName, placeName, ...item }) => ({
      ...item,
      classId: null,
      placeName:
        placeName === organizationName
          ? organizationName
          : `${placeName}, ${organizationName}`,
    })),
  ].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

/** Said before writing and in the conversation, to both people. */
export const guardiansCanReadText = 'Guardians can read this conversation.';

/** Mailboxes named in the address. A class is named by `classId` instead. */
export const mailboxes = [
  'inbox',
  'unread',
  'follow-up',
  'sent',
  'announcements',
  'safety',
] as const;
export type Mailbox = (typeof mailboxes)[number];

export function readMailbox(value: string | null, team: boolean): Mailbox {
  const box = mailboxes.find((item) => item === value);
  return !box || (box === 'safety' && !team) ? 'inbox' : box;
}

type Defined<T> = {
  [K in keyof T as undefined extends T[K] ? never : K]: T[K];
} & {
  [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<
    T[K],
    undefined
  >;
};

/** Leaves out properties without a value, for optional component properties. */
export function defined<T extends object>(value: T): Defined<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, item]) => item !== undefined),
  ) as Defined<T>;
}

export function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? name;
}

const tones: readonly MessageClassTone[] = [
  'blue',
  'rose',
  'green',
  'amber',
  'teal',
  'orange',
];

/** Each class keeps one tone on the page, in the order the classes are listed. */
export function classTone(
  classes: readonly Pick<MessageClass, 'classId'>[],
  classId: string | null,
): MessageClassTone {
  const index = classes.findIndex((item) => item.classId === classId);
  return tones[index % tones.length] ?? 'blue';
}

const dayMs = 86_400_000;

/** The heading a message sits under, in the reader's own time zone. */
export function dayGroup(value: string | null, now = new Date()): string {
  if (!value) return 'No messages yet';
  const day = formatDate(new Date(value));
  if (day === formatDate(now)) return 'Today';
  if (day === formatDate(new Date(now.getTime() - dayMs))) return 'Yesterday';
  return now.getTime() - Date.parse(value) < 7 * dayMs
    ? 'Last 7 days'
    : 'Earlier';
}

export function shortTime(value: string | null, now = new Date()): string {
  if (!value) return '';
  const full = formatDateTime(value);
  const day = formatDate(new Date(value));
  return day === formatDate(now)
    ? full.replace(day, '').replace(/^\W+/, '')
    : day;
}

export function isDiscussion(thread: Pick<MessageThread, 'threadKind'>) {
  return (
    thread.threadKind === 'class_discussion' ||
    thread.threadKind === 'lesson_discussion'
  );
}

export const threadKindLabels: Record<MessageThread['threadKind'], string> = {
  private: 'Direct message',
  class_discussion: 'Discussion',
  lesson_discussion: 'Lesson discussion',
  study_group: 'Study group',
  session_chat: 'Classroom chat',
};

export function isUnread(
  thread: Pick<MessageThread, 'unreadCount' | 'markedUnread'>,
) {
  return thread.unreadCount > 0 || thread.markedUnread;
}

/** Who a row is about: the other person, or whoever started the discussion. */
export function threadPerson(thread: MessageThread) {
  if (thread.threadKind === 'private')
    return thread.peerName
      ? { id: thread.peerId ?? undefined, name: thread.peerName }
      : { id: undefined, name: thread.subject };
  return thread.firstMessage
    ? { id: thread.firstMessage.authorId, name: thread.firstMessage.authorName }
    : { id: undefined, name: thread.classTitle ?? thread.subject };
}

/** A message only the reader has written stays in Sent until someone answers. */
export function inMailbox(thread: MessageThread, box: Mailbox): boolean {
  switch (box) {
    case 'unread':
      return isUnread(thread);
    case 'follow-up':
      return thread.followUp;
    case 'sent':
      return thread.ownMessage !== null;
    case 'inbox':
      return !(thread.messageCount === 1 && thread.lastMessage?.isOwn);
    case 'announcements':
    case 'safety':
      return false;
  }
}

export function threadMatches(thread: MessageThread, search: string) {
  const words = search.trim().toLocaleLowerCase();
  return (
    !words ||
    [threadPerson(thread).name, thread.classTitle, thread.subject]
      .join(' ')
      .toLocaleLowerCase()
      .includes(words)
  );
}

export function threadTime(thread: MessageThread, box: Mailbox) {
  return box === 'sent'
    ? (thread.ownMessage?.sentAt ?? null)
    : thread.lastMessageAt;
}

export function threadPreview(thread: MessageThread, box: Mailbox) {
  if (box === 'sent' && thread.ownMessage)
    return `You: ${thread.ownMessage.body}`;
  const last = thread.lastMessage;
  return last
    ? `${last.isOwn ? 'You' : firstName(last.authorName)}: ${last.body}`
    : undefined;
}

export function sortedThreads(threads: readonly MessageThread[], box: Mailbox) {
  return [...threads].sort(
    (a, b) =>
      (threadTime(b, box) ?? '').localeCompare(threadTime(a, box) ?? '') ||
      a.threadId.localeCompare(b.threadId),
  );
}

export function threadRow(
  thread: MessageThread,
  box: Mailbox,
  links: {
    classTag?: MessageRow['classTag'];
    onOpenPerson?: (() => void) | undefined;
  },
  now = new Date(),
): MessageRow {
  const time = threadTime(thread, box);
  return defined({
    id: thread.threadId,
    name: threadPerson(thread).name,
    subject: thread.subject,
    preview: threadPreview(thread, box),
    time: shortTime(time, now),
    dateLabel: dayGroup(time, now),
    unread: isUnread(thread),
    followUp: thread.followUp,
    kindLabel: threadKindLabels[thread.threadKind],
    status:
      thread.state === 'open'
        ? undefined
        : {
            label: thread.state === 'locked' ? 'Locked' : 'Ended',
            tone: 'neutral' as const,
          },
    classTag: links.classTag,
    onOpenPerson: links.onOpenPerson,
  });
}

/** Said above every reply, so nobody has to guess who will read it. */
export function replyAudience(thread: MessageThread) {
  const person = threadPerson(thread).name;
  switch (thread.threadKind) {
    case 'private':
      return {
        audience: `Private to you and ${person}.${thread.guardiansCanRead ? ` ${guardiansCanReadText}` : ''}`,
        sendLabel: `Send to ${firstName(person)}`,
        label: 'Write a reply',
      };
    case 'study_group':
      return {
        audience: 'Everyone in this study group can read your reply.',
        sendLabel: 'Reply to group',
        label: 'Write a reply',
      };
    case 'session_chat':
      return {
        audience: 'Everyone in this classroom can read your reply.',
        sendLabel: 'Reply to classroom',
        label: 'Write a reply',
      };
    default:
      return {
        audience: `Everyone in ${thread.classTitle ?? 'this class'} can read your reply.`,
        sendLabel: 'Reply to class',
        label: 'Reply in thread',
      };
  }
}

export function readOnlyReason(thread: MessageThread) {
  if (thread.state === 'locked')
    return 'This discussion is locked. You can read it, but nobody can add to it.';
  if (thread.state === 'closed')
    return 'This conversation has ended. You can read it, but nobody can add to it.';
  return 'You can read this conversation, but new messages cannot be sent.';
}

/** Someone, or a class, that a new message can go to. */
export type Recipient =
  | { kind: 'class'; id: string; classId: string; name: string }
  | {
      kind: 'person';
      id: string;
      personId: string;
      name: string;
      detail?: string;
      guardiansCanRead: boolean;
      /** Written inside a class, so the conversation carries its tag. */
      classId?: string;
      guardianAuthorityId?: string;
    };

export function recipientAudience(recipient: Recipient) {
  if (recipient.kind === 'class')
    return {
      title: `Everyone in ${recipient.name} will see this`,
      description:
        'It will be posted as a class discussion that anyone in the class can reply to.',
      wide: true,
    };
  return {
    title: `Private to you and ${recipient.name}`,
    description: recipient.guardiansCanRead
      ? guardiansCanReadText
      : 'Nobody else in the class will see it.',
  };
}

export function recipientSendLabel(recipient: Recipient | undefined) {
  if (!recipient) return 'Send';
  return recipient.kind === 'class'
    ? 'Post to everyone in class'
    : `Send to ${firstName(recipient.name)}`;
}
