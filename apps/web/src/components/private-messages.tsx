import { Button, Combobox, Notice, Panel } from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import {
  contactOption,
  guardiansCanReadText,
  useMessageContacts,
  type Contact,
} from '../lib/private-messages.js';
import { useSdkQuery } from '../lib/query.js';
import { useDebounced } from '../lib/use-debounced.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';
import { RequestScope } from './request-scope.js';
import { useSafetyAlertPlaces } from './safety-alerts.js';
import { useGuardedNavigate } from './unsaved-changes-guard.js';

function RecipientSelector({
  id,
  value,
  onChange,
  disabled,
  chosen,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  /** Someone already chosen in People. */
  chosen?: Contact;
}) {
  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim());
  const [selected, setSelected] = useState(chosen);
  const contacts = useMessageContacts({
    ...(search ? { search } : {}),
  });
  const listed = contacts.data?.items ?? [];
  const known =
    value &&
    selected?.personId === value &&
    !listed.some((contact) => contact.personId === value)
      ? [selected, ...listed]
      : listed;
  return (
    <div
      onInput={(event: FormEvent<HTMLDivElement>) => {
        if (event.target instanceof HTMLInputElement)
          setQuery(event.target.value);
      }}
    >
      <Combobox
        id={id}
        options={known.map(contactOption)}
        value={value}
        onValueChange={(next) => {
          setSelected(known.find((contact) => contact.personId === next));
          onChange(next);
        }}
        placeholder="Search by name"
        emptyMessage={
          contacts.loading
            ? 'Finding people.'
            : contacts.error
              ? 'People could not be loaded. Try again.'
              : search
                ? 'No one you can message matches that name.'
                : 'There is no one you can message yet.'
        }
        disabled={disabled}
        required
      />
      {known.find((contact) => contact.personId === value)?.guardiansCanRead ? (
        <Notice tone="info">{guardiansCanReadText}</Notice>
      ) : null}
    </div>
  );
}

/** Starts a private conversation with one person, found by name. */
export function PrivateMessageComposer({
  personId,
  onCreated,
  onCancel,
}: {
  personId?: string;
  onCreated: (threadId: string) => void;
  onCancel: () => void;
}) {
  const { client, headers } = useScopedSdk();
  const person = useMessageContacts({
    enabled: Boolean(personId),
    ...(personId ? { personId } : {}),
  });
  const chosen = person.data?.items.find((item) => item.personId === personId);
  const alerts = useSafetyAlertPlaces();
  const navigate = useGuardedNavigate();
  const loading = Boolean(personId) && person.loading && !person.data;
  return (
    <Panel
      title="New message"
      description="A private conversation between you and one other person."
      actions={
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      }
    >
      {alerts.data?.length ? (
        <Notice tone="info">
          Do you feel unsafe, or are you worried about someone? You can tell the
          safeguarding team instead. Guardians cannot see it.{' '}
          <Button
            type="button"
            variant="secondary"
            onClick={() => void navigate('/learning/support')}
          >
            Send a safety alert
          </Button>
        </Notice>
      ) : null}
      {personId && !loading && !chosen ? (
        <Notice tone="info">
          You cannot message that person now. Choose someone else.
        </Notice>
      ) : null}
      {loading ? null : (
        <OperationForm
          key={chosen?.personId ?? ''}
          fields={[
            {
              name: 'recipient',
              label: 'To',
              required: true,
              ...(chosen ? { initialValue: chosen.personId } : {}),
              renderControl: ({ id, value, onChange, disabled }) => (
                <RecipientSelector
                  id={id}
                  value={formText(value)}
                  onChange={onChange}
                  disabled={disabled}
                  {...(chosen ? { chosen } : {})}
                />
              ),
            },
            {
              name: 'subject',
              label: 'Subject',
              required: true,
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
          onSubmit={async (values) => {
            const recipientId = formText(values['recipient']);
            // The organization the two people share, as the server lists it.
            const recipient = unwrap(
              await client.GET('/api/v1/me/message-contacts', {
                headers,
                params: { query: { personId: recipientId } },
              }),
            ).items[0];
            if (!recipient)
              throw new Error(
                'You cannot message that person now. Choose someone else.',
              );
            return unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/private-threads',
                {
                  headers,
                  params: {
                    path: { organizationId: recipient.organizationId },
                  },
                  body: {
                    recipientId,
                    subject: formText(values['subject']).trim(),
                    body: formText(values['body']).trim(),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                },
              ),
            );
          }}
          onSuccess={(result) => onCreated(result.threadId)}
        />
      )}
    </Panel>
  );
}

/** Whether this conversation is still open to the reader, and blocking. */
export function PrivateThreadControls({
  threadId,
  onChanged,
}: {
  threadId: string;
  onChanged: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const path = { threadId };
  const thread = useSdkQuery(
    `${scopeKey}:private-thread:${threadId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/me/communication-threads/{threadId}/private-context',
          { headers, signal, params: { path } },
        ),
      ),
  );
  const current = thread.data;
  if (!current) return null;
  return (
    <>
      {current.blocked ? (
        <Notice tone="info">
          You blocked {current.peerName}. Neither of you can send messages to
          the other.
        </Notice>
      ) : current.canPost ? null : (
        <Notice tone="info">
          You can read this conversation, but new messages cannot be sent.
        </Notice>
      )}
      {current.blocked || current.canBlock ? (
        <OperationForm
          key={String(current.blocked)}
          compact
          fields={[]}
          submitLabel={
            current.blocked
              ? `Unblock ${current.peerName}`
              : `Block ${current.peerName}`
          }
          {...(current.blocked ? {} : { submitTone: 'danger' as const })}
          onSubmit={async () =>
            unwrap(
              await client.PUT(
                '/api/v1/me/communication-threads/{threadId}/block',
                {
                  headers,
                  params: { path },
                  body: { blocked: !current.blocked },
                },
              ),
            )
          }
          onSuccess={() => {
            void thread.refetch();
            onChanged();
          }}
        />
      ) : null}
    </>
  );
}

/** Messages people reported, for the managers who decide. Nothing is shown to
 * anyone else, or when there is nothing to decide. */
export function ReportedMessages({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [params] = useSearchParams();
  const requested = params.get('request');
  const reports = useSdkQuery(
    `${scopeKey}:message-reports:${organizationId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/message-reports',
              {
                headers,
                signal,
                params: {
                  path: { organizationId },
                  query: { limit: 50, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal },
      ),
  );
  if (reports.error)
    return (
      <Notice tone="danger">
        Reported messages could not be loaded.{' '}
        <Button
          type="button"
          variant="secondary"
          onClick={() => void reports.refetch()}
        >
          Try again
        </Button>
      </Notice>
    );
  const items = (reports.data?.items ?? []).filter(
    (item) => !requested || item.reportId === requested,
  );
  if (!items.length && !requested) return null;
  return (
    <RequestScope
      requested={requested}
      ready={Boolean(reports.data)}
      found={items.length > 0}
      allHref="/messages"
      allLabel="Show all reported messages"
    >
      {items.length ? (
        <Panel
          title="Reported messages"
          description="You see only the message that was reported. Removing it takes it out of the conversation for everyone."
        >
          <ul className="workspace-list">
            {items.map((report) => (
              <li key={report.reportId}>
                <p>
                  {report.authorName}, {formatDateTime(report.sentAt)}
                </p>
                <blockquote>{report.body}</blockquote>
                <p>
                  Reported by {report.reporterName}: {report.reason}
                </p>
                <OperationForm
                  fields={[
                    {
                      name: 'decision',
                      label: 'Decision',
                      type: 'select',
                      required: true,
                      options: [
                        { value: 'remove', label: 'Remove the message' },
                        { value: 'keep', label: 'Leave it in place' },
                      ],
                    },
                    { name: 'reason', label: 'Reason', required: true },
                  ]}
                  submitLabel="Save decision"
                  onSubmit={async (values) =>
                    unwrap(
                      await client.POST(
                        '/api/v1/organizations/{organizationId}/message-reports/{reportId}/decision',
                        {
                          headers,
                          params: {
                            path: { organizationId, reportId: report.reportId },
                          },
                          body: {
                            remove: formText(values['decision']) === 'remove',
                            reason: formText(values['reason']).trim(),
                          },
                        },
                      ),
                    )
                  }
                  onSuccess={() => reports.refetch()}
                />
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </RequestScope>
  );
}
