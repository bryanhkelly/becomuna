import {
  DirectoryTable,
  EmptyState,
  PageFrame,
  PageHeader,
  WorkspaceNotice,
  WorkspacePanel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { OperationForm, formText } from '../components/operation-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type ConferenceSeries = {
  id: string;
  operationId: string;
  organizerId: string;
  title: string;
  state: string;
  slotCount: number;
};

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
  const start = new Date(item.startsAt).toLocaleString();
  return item.endsAt
    ? `${start} - ${new Date(item.endsAt).toLocaleString()}`
    : start;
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
            {slot.startsAt
              ? new Date(slot.startsAt).toLocaleString()
              : 'Unscheduled'}
          </span>
          <span>
            {slot.endsAt
              ? new Date(slot.endsAt).toLocaleString()
              : 'No end time'}
          </span>
          <span className="status-label">
            {slot.remaining} of {slot.capacity} remaining
          </span>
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
          <span className="status-label">{note.visibility}</span>
          <strong>{note.authorId}</strong>
          {note.createdAt ? (
            <small>{new Date(note.createdAt).toLocaleString()}</small>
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
        params: { query: { operationId, limit: 100 } },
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
        params: { query: { limit: 100 } },
      });
      return unwrap(response);
    },
  );
  const seriesColumns = useMemo<DirectoryColumn<ConferenceSeries>[]>(
    () => [
      { id: 'title', title: 'Series', render: (item) => item.title },
      { id: 'state', title: 'State', render: (item) => item.state },
      { id: 'slots', title: 'Slots', render: (item) => item.slotCount },
    ],
    [],
  );
  const bookingColumns = useMemo<DirectoryColumn<ConferenceBooking>[]>(
    () => [
      { id: 'title', title: 'Conference', render: (item) => item.title },
      {
        id: 'window',
        title: 'Scheduled time',
        render: (item) => formatWindow(item),
      },
      { id: 'learner', title: 'Learner', render: (item) => item.learnerId },
      { id: 'state', title: 'State', render: (item) => item.state },
    ],
    [],
  );

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Family and staff"
        title="Parent-teacher conferences"
        subtitle="Authorized dependent availability, booking, rescheduling, preparation, and actual conference outcome."
      />
      <WorkspaceNotice tone="info">
        A booking reserves a slot. It is not proof that a conference was held.
        Times are rendered from server-provided timestamps in the browser's
        locale; the booking request still uses the canonical learner and slot
        identifiers.
      </WorkspaceNotice>
      <div className="operations-grid">
        <WorkspacePanel title="Conference series">
          <DirectoryTable
            label="Conference series"
            caption="Authorized conference series for the current operation."
            rows={series.data?.items || []}
            columns={seriesColumns}
            rowKey={(item) => item.id}
            loading={series.loading ? 'Loading conference series.' : false}
            {...(series.error instanceof Error
              ? { error: series.error.message }
              : {})}
            onRetry={() => void series.refetch()}
            empty={<EmptyState title="No conference series" kind="records" />}
          />
        </WorkspacePanel>
        <WorkspacePanel title="Conference bookings">
          <DirectoryTable
            label="Conference bookings"
            caption="Authorized bookings and conference states for this context."
            rows={bookings.data?.items || []}
            columns={bookingColumns}
            rowKey={(item) => item.id}
            loading={bookings.loading ? 'Loading conference bookings.' : false}
            {...(bookings.error instanceof Error
              ? { error: bookings.error.message }
              : {})}
            onRetry={() => void bookings.refetch()}
            empty={<EmptyState title="No conference bookings" kind="records" />}
          />
        </WorkspacePanel>
      </div>
      <WorkspacePanel title="Available slots for a learner">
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
                    limit: 100,
                  },
                },
              }),
            )
          }
        />
      </WorkspacePanel>
      <div className="operations-grid">
        <WorkspacePanel title="Book conference">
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
            onSuccess={() => void bookings.refetch()}
          />
        </WorkspacePanel>
        <WorkspacePanel title="Reschedule booking">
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
            onSuccess={() => void bookings.refetch()}
          />
        </WorkspacePanel>
        <WorkspacePanel title="Cancel booking">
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
            onSuccess={() => void bookings.refetch()}
          />
        </WorkspacePanel>
        <WorkspacePanel title="Create conference series">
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
            onSuccess={() => void series.refetch()}
          />
        </WorkspacePanel>
        <WorkspacePanel title="Publish conference series">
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
            onSuccess={() => void series.refetch()}
          />
        </WorkspacePanel>
        <WorkspacePanel title="Create conference slot">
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
            onSuccess={() => void series.refetch()}
          />
        </WorkspacePanel>
        <WorkspacePanel title="Prepare conference">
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
        </WorkspacePanel>
        <WorkspacePanel title="Complete conference">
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
            onSuccess={() => void bookings.refetch()}
          />
        </WorkspacePanel>
        <WorkspacePanel title="Read permitted conference notes">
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
        </WorkspacePanel>
      </div>
    </PageFrame>
  );
}
