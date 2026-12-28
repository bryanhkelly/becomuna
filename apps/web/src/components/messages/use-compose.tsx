import { Notice } from '@becomuna/brentwood';
import type { MessageCompose } from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { requestErrorMessage } from '../../lib/api-error.js';
import { unwrap } from '../../lib/api.js';
import {
  classTone,
  defined,
  recipientAudience,
  recipientSendLabel,
  type MessageClass,
  type Recipient,
} from '../../lib/messages.js';
import {
  contactOption,
  useMessageContacts,
} from '../../lib/private-messages.js';
import { useUnsavedChangesRegistration } from '../../lib/unsaved-changes.js';
import { useDebounced } from '../../lib/use-debounced.js';
import { useClassPeople } from '../../lib/use-messages.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../../lib/use-sdk-mutation.js';

/** A new message to one person, or a new post to a class. */
export function useCompose(input: {
  open: boolean;
  /** Someone already chosen in People or in their details. */
  personId: string | undefined;
  /** The class being read. People in it are offered, and messages carry its tag. */
  classId: string | undefined;
  classes: readonly MessageClass[];
  onClose: () => void;
  onSent: (threadId: string, recipient: Recipient) => void;
}): MessageCompose | undefined {
  const { open, personId, classId, classes } = input;
  const { client, headers } = useScopedSdk();
  const [chosen, setChosen] = useState<Recipient>();
  const [cleared, setCleared] = useState(false);
  const [query, setQuery] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [checked, setChecked] = useState(false);
  const send = useSdkMutation<{ threadId: string }>('new-message');
  const search = useDebounced(query.trim());
  const contacts = useMessageContacts({
    enabled: open && !classId,
    ...(search ? { search } : {}),
  });
  const known = useMessageContacts({
    enabled: open && Boolean(personId) && !classId,
    ...(personId ? { personId } : {}),
  });
  const classPeople = useClassPeople(classId ? [classId] : [], open);
  const [owner] = useState(() => Symbol('new-message'));
  useUnsavedChangesRegistration(
    owner,
    subject.trim() !== '' || body.trim() !== '',
  );

  const fromContacts = (
    items: NonNullable<typeof contacts.data>['items'],
  ): Recipient[] =>
    items.map((contact) => ({
      kind: 'person',
      id: contact.personId,
      personId: contact.personId,
      name: contact.displayName,
      detail: contactOption(contact).description,
      guardiansCanRead: contact.guardiansCanRead,
    }));
  const fromClass: Recipient[] = classId
    ? (classPeople.data?.get(classId) ?? []).flatMap((person) => [
        ...(person.directAllowed
          ? [
              {
                kind: 'person' as const,
                id: person.personId,
                personId: person.personId,
                name: person.displayName,
                guardiansCanRead: person.guardiansCanRead,
                classId,
              },
            ]
          : []),
        ...person.guardianContexts.map((item) => ({
          kind: 'person' as const,
          id: `${person.personId}:${item.guardianAuthorityId}`,
          personId: person.personId,
          name: person.displayName,
          detail: `About ${item.dependentName}`,
          guardiansCanRead: false,
          classId,
          guardianAuthorityId: item.guardianAuthorityId,
        })),
      ])
    : [];
  const people = classId ? fromClass : fromContacts(contacts.data?.items ?? []);
  const words = query.trim().toLocaleLowerCase();
  const matching = [
    ...classes
      .filter((item) => item.canStartDiscussion)
      .filter((item) => !classId || item.classId === classId)
      .map((item): Recipient => ({
        kind: 'class',
        id: item.classId,
        classId: item.classId,
        name: item.title,
      })),
    ...people,
  ].filter((item) => item.name.toLocaleLowerCase().includes(words));
  const preset = personId
    ? classId
      ? fromClass.filter((item) => item.id.startsWith(personId))
      : fromContacts(known.data?.items ?? [])
    : [];
  const recipient =
    chosen ?? (!cleared && preset.length === 1 ? preset[0] : undefined);
  const source = classId ? classPeople : contacts;
  const looking = classId ? classPeople : known;

  if (!open) return undefined;

  /** Closing keeps what was written, without a recipient, for the next time. */
  function reset() {
    setChosen(undefined);
    setCleared(false);
    setQuery('');
    setChecked(false);
  }
  function close() {
    reset();
    input.onClose();
  }
  const subjectError = !subject.trim()
    ? 'Enter a subject.'
    : subject.trim().length > 120
      ? 'Use 120 characters or fewer.'
      : undefined;
  const bodyError = !body.trim()
    ? 'Write a message.'
    : body.trim().length > 4000
      ? 'Use 4,000 characters or fewer.'
      : undefined;
  function submit() {
    setChecked(true);
    if (!recipient || subjectError || bodyError) return;
    const text = { subject: subject.trim(), body: body.trim() };
    void send.execute(
      async (idempotencyKey) => {
        if (recipient.kind === 'class')
          return unwrap(
            await client.POST('/api/v1/classes/{classId}/discussions', {
              headers,
              params: { path: { classId: recipient.classId } },
              body: { ...text, idempotencyKey },
            }),
          );
        if (recipient.classId)
          return unwrap(
            await client.POST('/api/v1/classes/{classId}/private-threads', {
              headers,
              params: { path: { classId: recipient.classId } },
              body: {
                ...text,
                recipientId: recipient.personId,
                ...(recipient.guardianAuthorityId
                  ? { guardianAuthorityId: recipient.guardianAuthorityId }
                  : {}),
                idempotencyKey,
              },
            }),
          );
        // The organization the two people share, as the server lists it now.
        const contact = unwrap(
          await client.GET('/api/v1/me/message-contacts', {
            headers,
            params: { query: { personId: recipient.personId } },
          }),
        ).items[0];
        if (!contact)
          throw new Error(
            'You cannot message that person now. Choose someone else.',
          );
        return unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/private-threads',
            {
              headers,
              params: { path: { organizationId: contact.organizationId } },
              body: {
                ...text,
                recipientId: recipient.personId,
                idempotencyKey,
              },
            },
          ),
        );
      },
      {
        intent: JSON.stringify([recipient.id, text]),
        onAccepted: (result) => {
          reset();
          setSubject('');
          setBody('');
          input.onSent(result.threadId, recipient);
        },
      },
    );
  }
  const partial = !classId && Boolean(contacts.data?.nextCursor);
  return defined({
    onClose: close,
    recipient: recipient
      ? {
          name: recipient.name,
          audience: recipientAudience(recipient),
          onClear: () => {
            setChosen(undefined);
            setCleared(true);
          },
        }
      : undefined,
    query,
    onQueryChange: setQuery,
    options: source.data
      ? {
          kind: 'ready' as const,
          value: matching.map((item) =>
            defined({
              id: item.id,
              name: item.name,
              detail:
                item.kind === 'class'
                  ? 'Class, everyone can read it'
                  : item.detail,
              classTone:
                item.kind === 'class'
                  ? classTone(classes, item.classId)
                  : undefined,
            }),
          ),
        }
      : source.error
        ? {
            kind: 'error' as const,
            message: 'People could not be loaded. Try again.',
          }
        : { kind: 'loading' as const },
    onPick: (id: string) => setChosen(matching.find((item) => item.id === id)),
    recipientError:
      checked && !recipient ? 'Choose who this goes to.' : undefined,
    subject,
    onSubjectChange: setSubject,
    subjectError: checked ? subjectError : undefined,
    body,
    onBodyChange: setBody,
    bodyError: checked ? bodyError : undefined,
    sendLabel: recipientSendLabel(recipient),
    onSend: submit,
    pending: send.pending,
    error: send.error
      ? `Not sent. ${requestErrorMessage(send.error, 'Check your connection and try again.')}`
      : undefined,
    notice:
      personId && looking.data && !preset.length && !chosen ? (
        <Notice tone="info">
          You cannot message that person now. Choose someone else.
        </Notice>
      ) : partial && !recipient ? (
        <Notice tone="info">
          Not everyone is listed. Type a name to find someone.
        </Notice>
      ) : undefined,
  });
}
