import { Button, Link } from '@becomuna/brentwood';
import type { MessageDetails } from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { formatDateTime } from '../../lib/format.js';
import {
  classTone,
  defined,
  dayGroup,
  shortTime,
  sortedThreads,
  threadPerson,
  type MessageClass,
  type MessageThread,
} from '../../lib/messages.js';
import {
  contactOption,
  useMessageContacts,
} from '../../lib/private-messages.js';
import { recordPath } from '../../lib/record-routes.js';
import { useClassPeople } from '../../lib/use-messages.js';

type Subject =
  { kind: 'person'; id: string; name: string } | { kind: 'class'; id: string };

/** Person and class details over the page. Each leads to the other. */
export function useDetails(input: {
  classes: readonly MessageClass[];
  threads: readonly MessageThread[];
  onOpenThread: (thread: MessageThread) => void;
  onOpenClass: (classId: string) => void;
  onWrite: (personId: string) => void;
}) {
  const { classes, threads } = input;
  const [trail, setTrail] = useState<readonly Subject[]>([]);
  const people = useClassPeople(
    classes.map((item) => item.classId),
    trail.length > 0,
  );
  const shown = trail.at(-1);
  const person = shown?.kind === 'person' ? shown : undefined;
  const contact = useMessageContacts({
    enabled: Boolean(person),
    ...(person ? { personId: person.id } : {}),
  });
  const openPerson = (id: string, name: string) =>
    setTrail((prior) => [...prior, { kind: 'person', id, name }]);
  const openClass = (id: string) =>
    setTrail((prior) => [...prior, { kind: 'class', id }]);
  const close = () => setTrail([]);

  function recent(items: readonly MessageThread[]) {
    return {
      title: 'Recent messages',
      empty: 'No messages yet.',
      items: sortedThreads(items, 'inbox')
        .slice(0, 5)
        .map((thread) => ({
          id: thread.threadId,
          label: thread.subject,
          detail: thread.lastMessageAt
            ? shortTime(thread.lastMessageAt)
            : dayGroup(null),
          onOpen: () => {
            close();
            input.onOpenThread(thread);
          },
        })),
    };
  }
  const back =
    trail.length > 1
      ? {
          label: 'Back',
          onBack: () => setTrail((prior) => prior.slice(0, -1)),
        }
      : undefined;

  function details(): MessageDetails | undefined {
    if (shown?.kind === 'person') {
      const found = contact.data?.items.find(
        (item) => item.personId === shown.id,
      );
      const theirs = threads.filter(
        (thread) =>
          thread.peerId === shown.id ||
          (thread.threadKind !== 'private' &&
            thread.firstMessage?.authorId === shown.id),
      );
      const shared = classes.filter(
        (item) =>
          people.data
            ?.get(item.classId)
            ?.some((entry) => entry.personId === shown.id) ||
          theirs.some((thread) => thread.classId === item.classId),
      );
      const conversation = sortedThreads(
        theirs.filter((thread) => thread.peerId === shown.id),
        'inbox',
      )[0];
      return defined({
        title: shown.name,
        subtitle: found ? contactOption(found).description : undefined,
        person: {},
        state: contact.data
          ? undefined
          : contact.error
            ? {
                kind: 'error' as const,
                message: 'These details could not be loaded.',
              }
            : { kind: 'loading' as const },
        related: {
          title: 'Classes you share',
          empty: 'No shared classes.',
          items: shared.map((item) => ({
            id: item.classId,
            label: item.title,
            tone: classTone(classes, item.classId),
            onOpen: () => openClass(item.classId),
          })),
        },
        recent: recent(theirs),
        actions:
          found || conversation ? (
            <>
              {found ? (
                <Button asChild variant="outline">
                  <RouterLink
                    to={`/people?person=${encodeURIComponent(shown.id)}`}
                  >
                    View profile
                  </RouterLink>
                </Button>
              ) : null}
              <Button
                onClick={() => {
                  close();
                  if (conversation) input.onOpenThread(conversation);
                  else input.onWrite(shown.id);
                }}
              >
                {conversation ? 'Open messages' : 'Write a message'}
              </Button>
            </>
          ) : undefined,
        back,
        onClose: close,
      });
    }
    const course = classes.find((item) => item.classId === shown?.id);
    if (!course) return undefined;
    const listed = people.data?.get(course.classId) ?? [];
    return defined({
      title: course.title,
      subtitle: 'Class',
      state: people.data
        ? undefined
        : people.error
          ? {
              kind: 'error' as const,
              message: 'These details could not be loaded.',
            }
          : { kind: 'loading' as const },
      facts: [
        {
          label: 'Next session',
          value: course.nextSessionAt
            ? formatDateTime(course.nextSessionAt)
            : 'Nothing scheduled',
        },
        ...(course.nextSessionPlace
          ? [{ label: 'Place', value: course.nextSessionPlace }]
          : []),
      ],
      related: {
        title: 'People you can message',
        empty: 'No one yet.',
        items: listed.map((item) =>
          defined({
            id: item.personId,
            label: item.displayName,
            detail: item.guardianContexts.length
              ? `About ${item.guardianContexts.map((entry) => entry.dependentName).join(', ')}`
              : undefined,
            onOpen: () => openPerson(item.personId, item.displayName),
          }),
        ),
      },
      recent: recent(
        threads.filter((thread) => thread.classId === course.classId),
      ),
      actions: (
        <>
          <Link asChild>
            <RouterLink
              to={recordPath({
                kind: 'class',
                classId: course.classId,
                view: { as: course.teaches ? 'teaching' : 'learner' },
              })}
            >
              Open class
            </RouterLink>
          </Link>
          <Button
            onClick={() => {
              close();
              input.onOpenClass(course.classId);
            }}
          >
            Go to discussion
          </Button>
        </>
      ),
      back,
      onClose: close,
    });
  }
  return {
    details,
    openPerson,
    openClass,
    /** Used where a person is named without an identity to open. */
    personOf: (thread: MessageThread) => {
      const { id, name } = threadPerson(thread);
      return id ? () => openPerson(id, name) : undefined;
    },
  };
}
