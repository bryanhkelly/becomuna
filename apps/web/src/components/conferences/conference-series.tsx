import {
  Button,
  Drawer,
  EmptyState,
  Panel,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../../lib/api.js';
import { useTeachingCalendars } from '../../lib/conference-queries.js';
import { localDateTimeInstant } from '../../lib/personal-calendar.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { CollectionState } from '../collection-state.js';
import { useCommandConfirmation } from '../command-confirmation.js';
import { OperationForm, formText } from '../operation-form.js';

interface Series {
  id: string;
  title: string;
  state: string;
  slotCount: number;
}

function CreateSeries({
  operationId,
  refresh,
}: {
  operationId: string;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  return (
    <OperationForm
      compact
      fields={[
        {
          name: 'title',
          label: 'Name',
          description:
            'What families see when they book, such as Autumn conferences.',
          required: true,
        },
      ]}
      submitLabel="Create conferences"
      successLabel="Created as a draft. Add times, then open it to families."
      refresh={[refresh]}
      onSubmit={async (values) =>
        unwrap(
          await client.POST('/api/v1/conference-series', {
            headers,
            body: {
              operationId,
              title: formText(values['title']).trim(),
              idempotencyKey: formText(values['idempotencyKey']),
            },
          }),
        )
      }
    />
  );
}

/** Times for one series, once or every week, on a calendar chosen by name. */
function AddTimes({
  series,
  refresh,
}: {
  series: Series;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const calendars = useTeachingCalendars(true);
  const options = (calendars.data ?? []).map((item) => ({
    value: item.calendarId,
    label: item.name,
  }));
  const only = options.length === 1 ? options[0]?.value : undefined;
  if (calendars.error != null || (calendars.data && !options.length))
    return (
      <EmptyState
        title={
          calendars.error != null
            ? 'Calendars could not be loaded'
            : 'No calendar to use'
        }
        description={
          calendars.error != null
            ? 'Try again.'
            : 'Times are added to the calendar of a class you teach. You are not teaching a class with a calendar yet.'
        }
        {...(calendars.error != null
          ? {
              actions: (
                <Button type="button" onClick={() => void calendars.refetch()}>
                  Try again
                </Button>
              ),
            }
          : {})}
      />
    );
  if (!calendars.data) return <p>Loading calendars.</p>;
  return (
    <OperationForm
      compact
      draftKey={series.id}
      fields={[
        {
          name: 'calendarId',
          label: 'Calendar',
          required: true,
          type: 'select',
          options,
          ...(only ? { initialValue: only } : {}),
        },
        {
          name: 'title',
          label: 'Name on the calendar',
          required: true,
          initialValue: series.title,
        },
        {
          name: 'firstStart',
          label: 'First appointment starts',
          description: 'In your own time zone.',
          type: 'datetime-local',
          required: true,
        },
        {
          name: 'slotMinutes',
          label: 'Minutes for each',
          type: 'number',
          required: true,
          initialValue: 15,
        },
        {
          name: 'slotsPerDay',
          label: 'Appointments in a row',
          description: 'From 1 to 12.',
          type: 'number',
          required: true,
          initialValue: 4,
        },
        {
          name: 'weeks',
          label: 'Weeks to repeat',
          description: 'From 1 to 26. Use 1 for a single day.',
          type: 'number',
          required: true,
          initialValue: 1,
        },
        {
          name: 'capacity',
          label: 'Families for each appointment',
          type: 'number',
          required: true,
          initialValue: 1,
        },
      ]}
      submitLabel="Add times"
      successLabel="Times added."
      refresh={[refresh]}
      onSubmit={async (values) =>
        unwrap(
          await client.POST('/api/v1/conference-series/{seriesId}/slot-runs', {
            headers,
            params: { path: { seriesId: series.id } },
            body: {
              calendarId: formText(values['calendarId']),
              title: formText(values['title']).trim(),
              firstStartsAt: localDateTimeInstant(values['firstStart']),
              slotMinutes: Number(values['slotMinutes']),
              slotsPerDay: Number(values['slotsPerDay']),
              weeks: Number(values['weeks']),
              capacity: Number(values['capacity']),
              idempotencyKey: formText(values['idempotencyKey']),
            },
          }),
        )
      }
    />
  );
}

const states: Record<
  string,
  { label: string; tone: 'success' | 'neutral' | 'attention' }
> = {
  draft: { label: 'Draft', tone: 'attention' },
  published: { label: 'Open to families', tone: 'success' },
};

/** The conferences a teacher offers: name them, add times, open them. */
export function OfferedConferences({
  query,
  operationId,
}: {
  query: {
    data: { items: readonly Series[]; complete: boolean } | undefined;
    loading: boolean;
    error: unknown;
    refetch: () => Promise<void>;
  };
  operationId: string;
}) {
  const { client, headers } = useScopedSdk();
  const confirmation = useCommandConfirmation();
  const [creating, setCreating] = useState(false);
  const [adding, setAdding] = useState<Series>();
  const items = query.data?.items ?? [];
  return (
    <Panel
      title="Conferences you offer"
      actions={
        <Button type="button" onClick={() => setCreating(true)}>
          Offer conferences
        </Button>
      }
    >
      <CollectionState
        query={query}
        itemCount={items.length}
        loadingLabel="Loading the conferences you offer."
        emptyLabel="You are not offering conferences"
        emptyDescription="Offer conferences to let families choose a time with you."
        incompleteLabel="You may offer more conferences than are shown."
      >
        <RecordList label="Conferences you offer" presentation="plain">
          {items.map((item) => (
            <RecordRow
              key={item.id}
              title={item.title}
              detail={`${item.slotCount} ${item.slotCount === 1 ? 'appointment' : 'appointments'}`}
              status={
                <StatusBadge tone={states[item.state]?.tone ?? 'neutral'}>
                  {states[item.state]?.label ?? item.state}
                </StatusBadge>
              }
              actions={
                <Stack gap="compact">
                  {item.state === 'draft' || item.state === 'published' ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Add times to ${item.title}`}
                      onClick={() => setAdding(item)}
                    >
                      Add times
                    </Button>
                  ) : null}
                  {item.state === 'draft' && item.slotCount > 0 ? (
                    <Button
                      type="button"
                      size="sm"
                      aria-label={`Open ${item.title} to families`}
                      onClick={() =>
                        confirmation.open({
                          title: `Open ${item.title} to families?`,
                          description:
                            'Families of learners enrolled here can then book these times.',
                          confirmLabel: 'Open to families',
                          accepted: 'Families can now book.',
                          refresh: [query.refetch],
                          run: async () =>
                            unwrap(
                              await client.POST(
                                '/api/v1/conference-series/{seriesId}/publication',
                                {
                                  headers,
                                  params: { path: { seriesId: item.id } },
                                },
                              ),
                            ),
                        })
                      }
                    >
                      Open to families
                    </Button>
                  ) : null}
                </Stack>
              }
            />
          ))}
        </RecordList>
      </CollectionState>
      {confirmation.element}
      <Drawer
        title="Offer conferences"
        open={creating}
        onClose={() => setCreating(false)}
      >
        <CreateSeries operationId={operationId} refresh={query.refetch} />
      </Drawer>
      <Drawer
        title={adding ? `Add times to ${adding.title}` : 'Add times'}
        open={adding !== undefined}
        onClose={() => setAdding(undefined)}
      >
        {adding ? <AddTimes series={adding} refresh={query.refetch} /> : null}
      </Drawer>
    </Panel>
  );
}
