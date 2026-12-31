import { hasWorkspaceExperience } from '@becomuna/sdk';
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
import type { MessageRecordRef } from '../../lib/message-records.js';
import {
  contactOption,
  useMessageContacts,
} from '../../lib/private-messages.js';
import { useKeepDeviceDraft } from '../../lib/device-draft.js';
import { useDeviceDraftKey } from '../../lib/device-draft-key.js';
import { readDeviceDraft } from '../../lib/device-draft-storage.js';
import { useUnsavedChangesRegistration } from '../../lib/unsaved-changes.js';
import { useDebounced } from '../../lib/use-debounced.js';
import { useClassPeople } from '../../lib/use-messages.js';
import { useMessageRecord } from '../../lib/use-message-record.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../../lib/use-sdk-mutation.js';
import { RecoveredDraftNotice } from '../recovered-draft-notice.js';
import { TemplatePicker } from '../template-picker.js';
import { ComposeRecord } from './message-record.js';

/** A new message to one person, or a new post to a class. */
export function useCompose(input: {
  open: boolean;
  /** Someone already chosen in People or in their details. */
  personId: string | undefined;
  /** The class being read. People in it are offered, and messages carry its tag. */
  classId: string | undefined;
  classes: readonly MessageClass[];
  /** A record the message is about. Only people who belong to it are offered. */
  about: MessageRecordRef | undefined;
  onRemoveAbout: () => void;
  onClose: () => void;
  onSent: (threadId: string, recipient: Recipient) => void;
}): MessageCompose | undefined {
  const { open, personId, classId, classes } = input;
  const { client, headers, session } = useScopedSdk();
  const [chosen, setChosen] = useState<Recipient>();
  const [cleared, setCleared] = useState(false);
  const [query, setQuery] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [checked, setChecked] = useState(false);
  // What was being written when the tab closed comes back with the form.
  const draftKey = useDeviceDraftKey('new-message')('new');
  const [looked, setLooked] = useState(false);
  const [recovered, setRecovered] = useState(false);
  if (open && !looked) {
    setLooked(true);
    const kept = readDeviceDraft<{ subject: string; body: string }>(
      draftKey,
      '',
    );
    if (kept && !subject && !body) {
      setSubject(kept.subject ?? '');
      setBody(kept.body ?? '');
      setRecovered(true);
    }
  }
  const send = useSdkMutation<{ threadId: string }>('new-message');
  const search = useDebounced(query.trim());
  const recordRead = useMessageRecord(open ? input.about : undefined);
  // A record they cannot open is left out, and the message can still be sent.
  const about = recordRead.error ? undefined : input.about;
  const record = about ? recordRead.data?.about : undefined;
  const contacts = useMessageContacts({
    enabled: open && !classId && !about,
    ...(search ? { search } : {}),
  });
  const known = useMessageContacts({
    enabled: open && Boolean(personId) && !classId && !about,
    ...(personId ? { personId } : {}),
  });
  const classPeople = useClassPeople(classId ? [classId] : [], open);
  const [owner] = useState(() => Symbol('new-message'));
  const written = subject.trim() !== '' || body.trim() !== '';
  useUnsavedChangesRegistration(owner, written);
  useKeepDeviceDraft(owner, draftKey, '', { subject, body }, written);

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
  // Written inside the class when the class itself connects the two people.
  const fromRecord: Recipient[] = fromContacts(
    recordRead.data?.people ?? [],
  ).map((person) =>
    classId &&
    fromClass.some((item) => item.kind === 'person' && item.id === person.id)
      ? { ...person, classId }
      : person,
  );
  const people = about
    ? fromRecord
    : classId
      ? fromClass
      : fromContacts(contacts.data?.items ?? []);
  const words = query.trim().toLocaleLowerCase();
  const matching = [
    ...classes
      // A post to a whole class is never about one person's record.
      .filter((item) => item.canStartDiscussion && !about)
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
    ? about
      ? fromRecord.filter((item) => item.id === personId)
      : classId
        ? fromClass.filter((item) => item.id.startsWith(personId))
        : fromContacts(known.data?.items ?? [])
    : [];
  const recipient =
    chosen ?? (!cleared && preset.length === 1 ? preset[0] : undefined);
  // Both are read before anyone is offered, so nobody changes place after.
  const classReady = !classId || classPeople.data || classPeople.error;
  const recordSource = classReady ? recordRead : classPeople;
  const source = about ? recordSource : classId ? classPeople : contacts;
  const looking = about ? recordSource : classId ? classPeople : known;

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
    if (!recipient || subjectError || bodyError || (about && !record)) return;
    const text = { subject: subject.trim(), body: body.trim() };
    const mention = about ? { about } : {};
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
                ...mention,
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
                ...mention,
                recipientId: recipient.personId,
                idempotencyKey,
              },
            },
          ),
        );
      },
      {
        intent: JSON.stringify([recipient.id, text, mention]),
        onAccepted: (result) => {
          reset();
          setSubject('');
          setBody('');
          setRecovered(false);
          input.onSent(result.threadId, recipient);
        },
      },
    );
  }
  const recoveredNotice =
    recovered && written ? (
      <RecoveredDraftNotice
        onStartOver={() => {
          setSubject('');
          setBody('');
          setRecovered(false);
        }}
      />
    ) : undefined;
  const templates = (
    <TemplatePicker
      organizationId={
        hasWorkspaceExperience(session?.workspace, 'instructional') ||
        hasWorkspaceExperience(session?.workspace, 'administrative')
          ? (session?.workspace.organizationId ?? undefined)
          : undefined
      }
      disabled={send.pending}
      written={written}
      onPick={(template) => {
        setSubject(template.title);
        setBody(template.body);
      }}
    />
  );
  const partial = !about && !classId && Boolean(contacts.data?.nextCursor);
  const composeNotice = input.about ? (
    <ComposeRecord
      title={record?.title}
      pending={send.pending}
      problem={
        recordRead.error
          ? 'The record this message was about could not be opened, so it will not be mentioned.'
          : recordRead.data && !fromRecord.length
            ? 'There is nobody you can write to about this right now. Remove it to write to someone else.'
            : personId && looking.data && !preset.length && !chosen
              ? 'You cannot write to that person about this. Choose someone else.'
              : undefined
      }
      onRemove={input.onRemoveAbout}
    />
  ) : personId && looking.data && !preset.length && !chosen ? (
    <Notice tone="info">
      You cannot message that person now. Choose someone else.
    </Notice>
  ) : partial && !recipient ? (
    <Notice tone="info">
      Not everyone is listed. Type a name to find someone.
    </Notice>
  ) : undefined;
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
    notice: (
      <>
        {recoveredNotice}
        {composeNotice}
        {templates}
      </>
    ),
  });
}
