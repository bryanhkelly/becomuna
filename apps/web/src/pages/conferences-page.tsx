import { formatDateTime } from '../lib/format.js';
import { StatusBadge } from '@becomuna/brentwood';
import { ConferencesPage as ConferencesView } from '@becomuna/brentwood/pages';
import { useMemo } from 'react';
import { OperationForm, formText } from '../components/operation-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type ConferenceBooking = {
  id: string;
  seriesId: string;
  title: string;
  state: string;
  learnerId: string;
  startsAt: string | null;
  endsAt: string | null;
};

function formatWindow(item: ConferenceBooking): string {
  if (!item.startsAt) return 'Not scheduled';
  const start = formatDateTime(item.startsAt);
  return item.endsAt ? `${start} - ${formatDateTime(item.endsAt)}` : start;
}

function ConferenceSlotsResult({ result }: { result: unknown }) {
  const value = result as {
    items: {
      id: string;
      title: string;
      startsAt: string | null;
      endsAt: string | null;
      capacity: number;
      booked: number;
      remaining: number;
    }[];
  };
  if (!Array.isArray(value?.items)) {
    return (
      <p>The server response could not be rendered as conference slots.</p>
    );
  }
  if (value.items.length === 0) return <p>No available slots were returned.</p>;
  return (
    <ul className="workspace-list">
      {value.items.map((slot) => (
        <li key={slot.id}>
          <strong>{slot.title}</strong>
          <span>
            {slot.startsAt ? formatDateTime(slot.startsAt) : 'Unscheduled'}
          </span>
          <span>
            {slot.endsAt ? formatDateTime(slot.endsAt) : 'No end time'}
          </span>
          <StatusBadge>
            {slot.remaining} of {slot.capacity} remaining
          </StatusBadge>
          <code>{slot.id}</code>
        </li>
      ))}
    </ul>
  );
}

function ConferenceNotesResult({ result }: { result: unknown }) {
  const value = result as {
    items: {
      id: string;
      authorId: string;
      body: string;
      visibility: string;
      createdAt: string | null;
    }[];
  };
  if (!Array.isArray(value?.items)) {
    return (
      <p>The server response could not be rendered as conference notes.</p>
    );
  }
  if (value.items.length === 0) return <p>No permitted notes were returned.</p>;
  return (
    <ul className="workspace-list">
      {value.items.map((note) => (
        <li key={note.id}>
          <StatusBadge>{note.visibility}</StatusBadge>
          <strong>{note.authorId}</strong>
          {note.createdAt ? (
            <small>{formatDateTime(note.createdAt)}</small>
          ) : null}
          <p>{note.body}</p>
        </li>
      ))}
    </ul>
  );
}

export function ConferencesPage() {
  const { context } = useApiContext();
  const { session, headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const operationId = session?.workspace.operationId || '';
  const series = useSdkQuery(
    `${scopeKey}:conferences:series`,
    async (signal) => {
      if (!operationId) throw new Error('Select an operation workspace first.');
      const response = await client.GET('/api/v1/conference-series', {
        headers,
        signal,
        params: { query: { operationId, limit: 99 } },
      });
      return unwrap(response);
    },
  );
  const bookings = useSdkQuery(
    `${scopeKey}:conferences:bookings`,
    async (signal) => {
      const response = await client.GET('/api/v1/conference-bookings', {
        headers,
        signal,
        params: { query: { limit: 99 } },
      });
      return unwrap(response);
    },
  );

  return (
    <ConferencesView
      frameId="main-content"
      series={queryView(series, 'Loading conference series.')}
      seriesItems={series.data?.items ?? []}
      onRetrySeries={() => void series.refetch()}
      bookings={queryView(bookings, 'Loading conference bookings.')}
      bookingItems={(bookings.data?.items ?? []).map(
        (item: ConferenceBooking) => ({
          id: item.id,
          title: item.title,
          window: formatWindow(item),
          learnerId: item.learnerId,
          state: item.state,
        }),
      )}
      onRetryBookings={() => void bookings.refetch()}
      forms={{
        availableSlots: (
          <OperationForm
            fields={[
              {
                name: 'learnerId',
                label: 'Dependent learner ID',
                required: true,
              },
            ]}
            submitLabel="Read authorized slots"
            successLabel="Read complete."
            renderResult={(result) => <ConferenceSlotsResult result={result} />}
            onSubmit={async (values) =>
              unwrap(
                await client.GET('/api/v1/conference-slots', {
                  headers,
                  params: {
                    query: {
                      learnerId: formText(values['learnerId']).trim(),
                      limit: 99,
                    },
                  },
                }),
              )
            }
          />
        ),

        book: (
          <OperationForm
            compact
            fields={[
              { name: 'slotId', label: 'Slot ID', required: true },
              {
                name: 'learnerId',
                label: 'Dependent learner ID',
                required: true,
              },
            ]}
            submitLabel="Book slot"
            onSubmit={async (values) =>
              unwrap(
                await client.POST('/api/v1/conference-bookings', {
                  headers,
                  body: {
                    slotId: formText(values['slotId']).trim(),
                    learnerId: formText(values['learnerId']).trim(),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                }),
              )
            }
            onSuccess={bookings.refetch}
          />
        ),
        reschedule: (
          <OperationForm
            compact
            fields={[
              { name: 'bookingId', label: 'Booking ID', required: true },
              { name: 'slotId', label: 'Replacement slot ID', required: true },
              {
                name: 'learnerId',
                label: 'Dependent learner ID',
                required: true,
              },
            ]}
            submitLabel="Replace booking"
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/conference-bookings/{bookingId}/replacement',
                  {
                    headers,
                    params: {
                      path: { bookingId: formText(values['bookingId']).trim() },
                    },
                    body: {
                      slotId: formText(values['slotId']).trim(),
                      learnerId: formText(values['learnerId']).trim(),
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  },
                ),
              )
            }
            onSuccess={bookings.refetch}
          />
        ),
        cancel: (
          <OperationForm
            compact
            fields={[
              { name: 'bookingId', label: 'Booking ID', required: true },
            ]}
            submitLabel="Cancel booking"
            submitTone="danger"
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/conference-bookings/{bookingId}/cancellation',
                  {
                    headers,
                    params: {
                      path: { bookingId: formText(values['bookingId']).trim() },
                    },
                  },
                ),
              )
            }
            onSuccess={bookings.refetch}
          />
        ),
        createSeries: (
          <OperationForm
            compact
            fields={[{ name: 'title', label: 'Series title', required: true }]}
            submitLabel="Create draft series"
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
            onSuccess={series.refetch}
          />
        ),
        publishSeries: (
          <OperationForm
            compact
            fields={[{ name: 'seriesId', label: 'Series ID', required: true }]}
            submitLabel="Publish series"
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/conference-series/{seriesId}/publication',
                  {
                    headers,
                    params: {
                      path: { seriesId: formText(values['seriesId']).trim() },
                    },
                  },
                ),
              )
            }
            onSuccess={series.refetch}
          />
        ),
        createSlot: (
          <OperationForm
            compact
            fields={[
              { name: 'seriesId', label: 'Series ID', required: true },
              { name: 'calendarId', label: 'Calendar ID', required: true },
              { name: 'title', label: 'Slot title', required: true },
              {
                name: 'startsAt',
                label: 'Starts at (ISO time)',
                required: true,
              },
              { name: 'endsAt', label: 'Ends at (ISO time)', required: true },
              {
                name: 'capacity',
                label: 'Capacity',
                required: true,
                type: 'number',
              },
            ]}
            submitLabel="Create slot"
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/conference-series/{seriesId}/slots',
                  {
                    headers,
                    params: {
                      path: { seriesId: formText(values['seriesId']).trim() },
                    },
                    body: {
                      calendarId: formText(values['calendarId']).trim(),
                      title: formText(values['title']).trim(),
                      startsAt: formText(values['startsAt']).trim(),
                      endsAt: formText(values['endsAt']).trim(),
                      capacity: Number(values['capacity']),
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  },
                ),
              )
            }
            onSuccess={series.refetch}
          />
        ),
        officeHours: (
          <OperationForm
            compact
            fields={[
              { name: 'seriesId', label: 'Series ID', required: true },
              { name: 'calendarId', label: 'Calendar ID', required: true },
              {
                name: 'title',
                label: 'Slot title',
                required: true,
                initialValue: 'Office hours',
              },
              {
                name: 'firstStart',
                label: 'First slot starts (local time)',
                type: 'datetime-local',
                required: true,
              },
              {
                name: 'slotMinutes',
                label: 'Minutes per slot',
                type: 'number',
                required: true,
                initialValue: 15,
              },
              {
                name: 'slotsPerDay',
                label: 'Slots each week',
                description: 'From 1 to 12, one after another.',
                type: 'number',
                required: true,
                initialValue: 4,
              },
              {
                name: 'weeks',
                label: 'Weeks',
                description: 'From 1 to 26.',
                type: 'number',
                required: true,
                initialValue: 10,
              },
              {
                name: 'capacity',
                label: 'People per slot',
                type: 'number',
                required: true,
                initialValue: 1,
              },
            ]}
            submitLabel="Create office hours"
            successLabel="Office hours created."
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/conference-series/{seriesId}/slot-runs',
                  {
                    headers,
                    params: {
                      path: { seriesId: formText(values['seriesId']).trim() },
                    },
                    body: {
                      calendarId: formText(values['calendarId']).trim(),
                      title: formText(values['title']).trim(),
                      firstStartsAt: localDateTimeInstant(values['firstStart']),
                      slotMinutes: Number(values['slotMinutes']),
                      slotsPerDay: Number(values['slotsPerDay']),
                      weeks: Number(values['weeks']),
                      capacity: Number(values['capacity']),
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  },
                ),
              )
            }
            onSuccess={series.refetch}
          />
        ),
        prepare: (
          <OperationForm
            compact
            fields={[
              { name: 'bookingId', label: 'Booking ID', required: true },
              {
                name: 'body',
                label: 'Preparation note',
                required: true,
                type: 'textarea',
              },
              {
                name: 'visibility',
                label: 'Visibility',
                required: true,
                type: 'select',
                options: [
                  { value: 'staff_private', label: 'Staff private' },
                  {
                    value: 'authorized_participants',
                    label: 'Authorized participants',
                  },
                ],
              },
            ]}
            submitLabel="Record preparation"
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/conference-bookings/{bookingId}/preparation',
                  {
                    headers,
                    params: {
                      path: { bookingId: formText(values['bookingId']).trim() },
                    },
                    body: {
                      body: formText(values['body']),
                      visibility: formText(values['visibility']) as
                        'staff_private' | 'authorized_participants',
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  },
                ),
              )
            }
          />
        ),
        complete: (
          <OperationForm
            compact
            fields={[
              { name: 'bookingId', label: 'Booking ID', required: true },
              {
                name: 'outcome',
                label: 'Outcome',
                required: true,
                type: 'select',
                options: [
                  { value: 'held', label: 'Held' },
                  { value: 'no_show', label: 'No show' },
                ],
              },
              {
                name: 'note',
                label: 'Outcome note',
                required: true,
                type: 'textarea',
              },
              {
                name: 'visibility',
                label: 'Visibility',
                required: true,
                type: 'select',
                options: [
                  { value: 'staff_private', label: 'Staff private' },
                  {
                    value: 'authorized_participants',
                    label: 'Authorized participants',
                  },
                ],
              },
              { name: 'followUpTitle', label: 'Follow-up title' },
            ]}
            submitLabel="Record outcome"
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/conference-bookings/{bookingId}/completion',
                  {
                    headers,
                    params: {
                      path: { bookingId: formText(values['bookingId']).trim() },
                    },
                    body: {
                      outcome: formText(values['outcome']) as
                        'held' | 'no_show',
                      note: formText(values['note']),
                      visibility: formText(values['visibility']) as
                        'staff_private' | 'authorized_participants',
                      ...(formText(values['followUpTitle']).trim()
                        ? {
                            followUp: {
                              title: formText(values['followUpTitle']).trim(),
                            },
                          }
                        : {}),
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  },
                ),
              )
            }
            onSuccess={bookings.refetch}
          />
        ),
        readNotes: (
          <OperationForm
            compact
            fields={[
              { name: 'bookingId', label: 'Booking ID', required: true },
            ]}
            submitLabel="Read notes"
            successLabel="Read complete."
            renderResult={(result) => <ConferenceNotesResult result={result} />}
            onSubmit={async (values) =>
              unwrap(
                await client.GET(
                  '/api/v1/conference-bookings/{bookingId}/notes',
                  {
                    headers,
                    params: {
                      path: { bookingId: formText(values['bookingId']).trim() },
                    },
                  },
                ),
              )
            }
          />
        ),
      }}
    />
  );
}
