import {
  AgendaList,
  Button,
  EmptyState,
  Notice,
  PageFrame,
  PageHeader,
  Panel,
  QueryState,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useGuardedNavigate } from '../components/unsaved-changes-guard.js';
import { formText, OperationForm } from '../components/operation-form.js';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { viewerTimeZone } from '../lib/format.js';
import {
  eventPurposes,
  eventVisibilities,
  organizationEventEntry,
} from '../lib/organization-events.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSession } from '../lib/session.js';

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

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Organization"
        title="Events"
        subtitle="Community, organization and recruitment events for this operation. Drafts stay off every calendar until you publish them."
      />
      {!operationId ? (
        <Notice tone="info">
          Choose an operation to see and plan its events.
        </Notice>
      ) : (
        <section className="page-stack">
          <QueryState
            loading={events.loading ? 'Loading events.' : undefined}
            error={
              events.error == null
                ? undefined
                : requestErrorMessage(events.error)
            }
            onRetry={() => void events.refetch()}
            isEmpty={!events.loading && entries.length === 0}
            empty={
              <EmptyState
                title="No events yet"
                description="Plan your first community, organization or recruitment event. It stays a draft until you publish it."
                kind="first-use"
                actions={
                  <Button asChild variant="default">
                    <a href="#plan-event">Plan an event</a>
                  </Button>
                }
              />
            }
          >
            <AgendaList
              entries={entries}
              showDate
              onEntryOpen={(entry) =>
                void navigate(`/events/${encodeURIComponent(entry.id)}`)
              }
            />
          </QueryState>
          <Panel
            id="plan-event"
            title="Plan an event"
            description={`The event starts as a draft. Times use your time zone, ${timezone}.`}
          >
            <OperationForm
              fields={[
                {
                  name: 'title',
                  label: 'Title',
                  required: true,
                },
                {
                  name: 'purpose',
                  label: 'Kind',
                  type: 'select',
                  required: true,
                  initialValue: 'community',
                  options: eventPurposes.map(([value, label]) => ({
                    value,
                    label,
                  })),
                },
                {
                  name: 'visibility',
                  label: 'Who can see it',
                  type: 'select',
                  required: true,
                  initialValue: 'public',
                  options: eventVisibilities.map(([value, label]) => ({
                    value,
                    label,
                  })),
                },
                {
                  name: 'description',
                  label: 'Description',
                  type: 'textarea',
                },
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
              ]}
              submitLabel="Create draft"
              successLabel="Draft created."
              onSubmit={async (values) => {
                const description = formText(values.description).trim();
                return unwrap(
                  await client.PUT('/api/v1/organization-events/{eventId}', {
                    params: {
                      path: { eventId: formText(values.idempotencyKey) },
                    },
                    body: {
                      operationId,
                      purpose: formText(values.purpose) as
                        'community' | 'organization' | 'recruitment',
                      visibility: formText(values.visibility) as
                        'public' | 'members' | 'invited',
                      title: formText(values.title),
                      ...(description ? { description } : {}),
                      startsAt: localDateTimeInstant(values.start),
                      endsAt: localDateTimeInstant(values.end),
                      timezone,
                    },
                  }),
                );
              }}
              onSuccess={(event) =>
                void navigate(`/events/${encodeURIComponent(event.id)}`)
              }
            />
          </Panel>
        </section>
      )}
    </PageFrame>
  );
}
