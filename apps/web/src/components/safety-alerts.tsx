import {
  Button,
  Notice,
  Panel,
  QueryState,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useState, type ReactNode } from 'react';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { canUseMessages } from '../lib/private-messages.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { MessageThreadPanel } from './message-thread-panel.js';
import { formText, OperationForm } from './operation-form.js';

const emergency =
  'If you or someone else is in danger now, call your local emergency number or tell an adult near you. This is not watched all the time.';

/** Where the reader, as a learner, can send a safety alert now. */
export function useSafetyAlertPlaces() {
  const { client, headers, scopeKey, session } = useScopedSdk();
  const enabled = canUseMessages(session);
  return useSdkQuery(
    `${scopeKey}:safety-alert-places:${enabled}`,
    async (signal) =>
      enabled
        ? unwrap(
            await client.GET('/api/v1/me/safety-alert-places', {
              headers,
              signal,
            }),
          ).items
        : [],
  );
}

function AlertConversation({
  reportId,
  onChanged,
}: {
  reportId: string;
  onChanged?: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const path = { reportId };
  const messages = useSdkQuery(
    `${scopeKey}:safety-alert:${reportId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/safety-alerts/{reportId}/messages', {
          headers,
          signal,
          params: { path },
        }),
      ),
  );
  return (
    <QueryState
      loading={
        messages.loading && !messages.data ? 'Loading safety alert.' : undefined
      }
      error={
        messages.error && !messages.data
          ? 'This safety alert could not be opened.'
          : undefined
      }
      onRetry={() => void messages.refetch()}
    >
      {messages.data ? (
        <MessageThreadPanel
          title="Safety alert"
          description="Only the learner who sent this and the safeguarding team can read it."
          messages={messages.data.items.map((item) => ({
            id: item.messageId,
            authorName: item.authorName,
            isOwn: item.isOwn,
            body: item.body,
            sentAt: item.sentAt,
            hidden: false,
          }))}
          complete
          {...(messages.data.canPost
            ? {
                onPost: async (body: string, idempotencyKey: string) =>
                  unwrap(
                    await client.POST(
                      '/api/v1/safety-alerts/{reportId}/messages',
                      {
                        headers,
                        params: { path },
                        body: { body, idempotencyKey },
                      },
                    ),
                  ),
              }
            : {})}
          onRefresh={() => {
            void messages.refetch();
            onChanged?.();
          }}
        />
      ) : null}
    </QueryState>
  );
}

function AlertForm({
  places,
  onSent,
}: {
  places: NonNullable<ReturnType<typeof useSafetyAlertPlaces>['data']>;
  onSent: (reportId: string) => void;
}) {
  const { client, headers } = useScopedSdk();
  const [chosen, setChosen] = useState(
    places.length === 1 ? (places[0]?.operationId ?? '') : '',
  );
  const place = places.find((item) => item.operationId === chosen);
  const readers = (place?.people ?? []).filter((person) => person.readsAlerts);
  return (
    <Panel
      title="Tell the safeguarding team"
      description="Use this if you feel unsafe, or are worried about yourself or someone else."
    >
      <Stack>
        <Notice tone="attention">{emergency}</Notice>
        {places.length > 1 ? (
          <Stack>
            <p>Where do you want to send it?</p>
            {places.map((item) => (
              <Button
                key={item.operationId}
                type="button"
                variant={
                  item.operationId === chosen ? 'outline-selected' : 'outline'
                }
                aria-pressed={item.operationId === chosen}
                onClick={() => setChosen(item.operationId)}
              >
                {item.organizationName}
              </Button>
            ))}
          </Stack>
        ) : null}
        {place ? (
          <>
            <p>
              {`${readers.map((person) => person.displayName).join(', ')} will read it. Your parents or guardians cannot see it in Becomuna. The team may have to tell someone else to keep you or another person safe.`}
            </p>
            <OperationForm
              key={place.operationId}
              fields={[
                {
                  name: 'body',
                  label: 'What do you want to tell us?',
                  type: 'textarea',
                  required: true,
                  validate: (value) =>
                    formText(value).trim().length > 4000
                      ? 'Use 4,000 characters or fewer.'
                      : undefined,
                },
                {
                  name: 'about',
                  label:
                    'Is it about someone who works here? They will not see it.',
                  type: 'select',
                  options: place.people.map((person) => ({
                    value: person.personId,
                    label: person.displayName,
                  })),
                },
              ]}
              submitLabel="Send safety alert"
              onSubmit={async (values) => {
                const aboutId = formText(values['about']);
                const sent = await client.POST('/api/v1/safety-alerts', {
                  headers,
                  body: {
                    operationId: place.operationId,
                    ...(aboutId ? { aboutId } : {}),
                    body: formText(values['body']).trim(),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                });
                if (sent.error)
                  throw new Error(
                    'Your alert was not sent. Please tell an adult you trust, or call your local emergency number if anyone is in danger. You can also try again.',
                  );
                return unwrap(sent);
              }}
              onSuccess={(sent) => onSent(sent.reportId)}
            />
          </>
        ) : null}
      </Stack>
    </Panel>
  );
}

/** Alerts in one list, with the chosen conversation below. */
function AlertList({
  operationId,
  initial,
  title,
  empty,
  action,
}: {
  /** The team's operation; without it, the learner's own alerts. */
  operationId?: string;
  initial?: string;
  title: string;
  /** Shown when there are none. Omit to show nothing at all. */
  empty?: string;
  action?: (onSent: (reportId: string) => void) => ReactNode;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [selected, setSelected] = useState(initial ?? '');
  const alerts = useSdkQuery(
    `${scopeKey}:safety-alerts:${operationId ?? 'mine'}`,
    (signal) =>
      iterateCollection(
        async (cursor) => {
          const page = { limit: 50, ...(cursor ? { cursor } : {}) };
          return unwrap(
            operationId
              ? await client.GET('/api/v1/safety-alerts', {
                  headers,
                  signal,
                  params: { query: { ...page, operationId } },
                })
              : await client.GET('/api/v1/me/safety-alerts', {
                  headers,
                  signal,
                  params: { query: page },
                }),
          );
        },
        { signal },
      ),
  );
  const items = alerts.data?.items ?? [];
  const shown = selected || undefined;
  return (
    <Stack>
      {action?.((reportId) => {
        setSelected(reportId);
        void alerts.refetch();
      })}
      {alerts.error || items.length || empty ? (
        <Panel title={title}>
          <QueryState
            loading={
              alerts.loading && !alerts.data
                ? 'Loading safety alerts.'
                : undefined
            }
            error={
              alerts.error ? 'Safety alerts could not be loaded.' : undefined
            }
            onRetry={() => void alerts.refetch()}
          >
            {items.length ? (
              <ul className="workspace-list">
                {items.map((item) => (
                  <li key={item.reportId}>
                    <Button
                      type="button"
                      variant={
                        item.reportId === selected
                          ? 'outline-selected'
                          : 'outline'
                      }
                      onClick={() => setSelected(item.reportId)}
                    >
                      {operationId
                        ? item.learnerName
                        : `Sent ${formatDateTime(item.sentAt)}`}
                    </Button>
                    <span>
                      Last message {formatDateTime(item.lastMessageAt)}
                    </span>
                    {item.caseState ? (
                      <StatusBadge>{item.caseState}</StatusBadge>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p>{empty}</p>
            )}
          </QueryState>
        </Panel>
      ) : null}
      {shown ? (
        <AlertConversation
          key={shown}
          reportId={shown}
          onChanged={() => void alerts.refetch()}
        />
      ) : null}
    </Stack>
  );
}

/** A learner's safety alerts. Undefined places mean none can be sent. */
export function LearnerSafetyAlerts({
  places,
  initial,
}: {
  places: NonNullable<ReturnType<typeof useSafetyAlertPlaces>['data']>;
  initial?: string;
}) {
  return (
    <AlertList
      title="Your safety alerts"
      {...(initial ? { initial } : {})}
      action={(onSent) =>
        places.length ? <AlertForm places={places} onSent={onSent} /> : null
      }
    />
  );
}

/** The safeguarding team's alerts and their conversations. */
export function TeamSafetyAlerts({
  operationId,
  initial,
}: {
  operationId: string;
  initial?: string;
}) {
  return (
    <AlertList
      operationId={operationId}
      title="Safety alerts from learners"
      {...(initial ? { initial } : {})}
    />
  );
}
