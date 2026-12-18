import {
  OrganizationEventsPage as OrganizationEventsView,
  type OrganizationEventDraft,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useGuardedNavigate } from '../components/unsaved-changes-guard.js';
import { unwrap } from '../lib/api.js';
import { viewerTimeZone } from '../lib/format.js';
import type { OperationField } from '../lib/operation-draft.js';
import {
  eventPurposes,
  eventVisibilities,
  organizationEventEntry,
} from '../lib/organization-events.js';
import { usePageDraft } from '../lib/page-draft.js';
import { commandState, queryView } from '../lib/page-state.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useSession } from '../lib/session.js';
import { recordPath } from '../lib/record-routes.js';

const purposeOptions = eventPurposes.map(([value, label]) => ({
  value,
  label,
}));
const visibilityOptions = eventVisibilities.map(([value, label]) => ({
  value,
  label,
}));

const emptyDraft: OrganizationEventDraft = {
  title: '',
  purpose: 'community',
  visibility: 'public',
  description: '',
  start: '',
  end: '',
  repeat: 'none',
  interval: '1',
  count: '6',
};

function wholeBetween(value: unknown, min: number, max: number) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max;
}

const fields: readonly OperationField[] = [
  { name: 'title', label: 'Title', required: true },
  {
    name: 'purpose',
    label: 'Kind',
    type: 'select',
    required: true,
    options: purposeOptions,
  },
  {
    name: 'visibility',
    label: 'Who can see it',
    type: 'select',
    required: true,
    options: visibilityOptions,
  },
  { name: 'description', label: 'Description', type: 'textarea' },
  {
    name: 'start',
    label: 'Start (local time)',
    type: 'datetime-local',
    required: true,
  },
  {
    name: 'end',
    label: 'End (local time)',
    type: 'datetime-local',
    required: true,
  },
  {
    name: 'repeat',
    label: 'Repeats',
    type: 'select',
    options: [
      { value: 'none', label: 'Does not repeat' },
      { value: 'daily', label: 'Daily' },
      { value: 'weekly', label: 'Weekly' },
      { value: 'monthly', label: 'Monthly' },
    ],
  },
  {
    name: 'interval',
    label: 'Every',
    type: 'number',
    validate: (value, values) =>
      values['repeat'] === 'none' || wholeBetween(value, 1, 12)
        ? undefined
        : 'Enter a whole number from 1 to 12.',
  },
  {
    name: 'count',
    label: 'Number of events',
    type: 'number',
    validate: (value, values) =>
      values['repeat'] === 'none' || wholeBetween(value, 2, 52)
        ? undefined
        : 'Enter a whole number from 2 to 52.',
  },
];

export function OrganizationEventsPage() {
  const { client, scopeKey } = useScopedSdk();
  const { session } = useSession();
  const navigate = useGuardedNavigate();
  const operationId = session?.workspace.operationId;
  const timezone = viewerTimeZone();
  const events = useSdkQuery(
    `${scopeKey}:organization-events:${operationId ?? 'none'}`,
    async (signal) => {
      if (!operationId) throw new Error('Choose an operation first.');
      return iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/organization-events', {
              signal,
              params: {
                query: {
                  operationId,
                  limit: 100,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { signal, maxPages: 10 },
      );
    },
  );
  const entries = [...(events.data?.items ?? [])]
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map(organizationEventEntry);
  const creation = useSdkMutation<{ id: string }>();
  const draft = usePageDraft(emptyDraft, fields, creation);

  return (
    <OrganizationEventsView
      frameId="main-content"
      hasOperation={Boolean(operationId)}
      events={queryView(events, 'Loading events.')}
      entries={entries}
      onRetry={() => void events.refetch()}
      onEntryOpen={(entry) =>
        void navigate(recordPath({ kind: 'event', eventId: entry.id }))
      }
      timeZone={timezone}
      purposeOptions={purposeOptions}
      visibilityOptions={visibilityOptions}
      draft={draft.values}
      onDraftChange={(next) => {
        if (creation.pending) return;
        draft.update(next);
        creation.reset();
      }}
      dirty={draft.dirty}
      errors={draft.errors}
      create={commandState(creation, 'Draft created.')}
      onCreate={() => {
        if (creation.pending || !operationId || !draft.validate()) return;
        const values = draft.values;
        void creation.execute(
          async (key) => {
            const description = values.description.trim();
            const body = {
              operationId,
              purpose: values.purpose as
                'community' | 'organization' | 'recruitment',
              visibility: values.visibility as 'public' | 'members' | 'invited',
              title: values.title,
              ...(description ? { description } : {}),
              startsAt: localDateTimeInstant(values.start),
              endsAt: localDateTimeInstant(values.end),
              timezone,
            };
            const repeat = values.repeat;
            if (
              repeat === 'daily' ||
              repeat === 'weekly' ||
              repeat === 'monthly'
            ) {
              const series = unwrap(
                await client.PUT(
                  '/api/v1/organization-event-series/{seriesId}',
                  {
                    params: { path: { seriesId: key } },
                    body: {
                      ...body,
                      frequency: repeat,
                      interval: Number(values.interval),
                      count: Number(values.count),
                    },
                  },
                ),
              );
              const first = series.occurrences[0];
              if (!first) throw new Error('The series has no events.');
              return { id: first.eventId };
            }
            return unwrap(
              await client.PUT('/api/v1/organization-events/{eventId}', {
                params: {
                  path: { eventId: key },
                },
                body,
              }),
            );
          },
          {
            onAccepted: (event) =>
              void navigate(recordPath({ kind: 'event', eventId: event.id })),
          },
        );
      }}
    />
  );
}
