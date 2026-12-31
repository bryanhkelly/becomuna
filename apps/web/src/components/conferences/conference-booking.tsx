import {
  Button,
  Field,
  Notice,
  Panel,
  RecordFacts,
  Select,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../../lib/api.js';
import {
  useConferenceNotes,
  useConferenceSlots,
  useConnectedPeople,
} from '../../lib/conference-queries.js';
import {
  availableSlots,
  conferenceStatus,
  conferenceWhen,
  type ConferenceBooking,
  type ConferenceSlot,
} from '../../lib/conferences.js';
import { formatDateTime } from '../../lib/format.js';
import { queryView } from '../../lib/page-state.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../../lib/use-sdk-mutation.js';
import { CollectionState } from '../collection-state.js';
import { ConfirmedCommand } from '../command-confirmation.js';
import { RecordMessageLink } from '../messages/message-record.js';
import { MutationNotice } from '../mutation-notice.js';
import { OperationForm, formText } from '../operation-form.js';

const visibilityOptions = [
  { value: 'authorized_participants', label: 'Shared with the family' },
  { value: 'staff_private', label: 'Staff only' },
];

function ConferenceNotes({ bookingId }: { bookingId: string }) {
  const { session } = useScopedSdk();
  const notes = useConferenceNotes(bookingId);
  const people = useConnectedPeople();
  const items = notes.data?.items ?? [];
  const author = (personId: string) => {
    if (personId === session?.actor.personId) return 'You';
    const person = people.data?.circles
      .flatMap((circle) => circle.people)
      .find((entry) => entry.personId === personId);
    return person ? `${person.givenName} ${person.familyName}` : 'School staff';
  };
  return (
    <Panel title="Notes">
      <CollectionState
        query={notes}
        itemCount={items.length}
        loadingLabel="Loading notes."
        emptyLabel="No notes to show"
        incompleteLabel="Additional notes may exist."
      >
        <Stack>
          {items.map((note) => (
            <Stack key={note.id} gap="compact">
              <strong>{author(note.authorId)}</strong>
              <span>{note.body}</span>
              <small>
                {[
                  note.createdAt ? formatDateTime(note.createdAt) : null,
                  note.visibility === 'staff_private'
                    ? 'Staff only'
                    : 'Shared with the family',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </Stack>
          ))}
        </Stack>
      </CollectionState>
    </Panel>
  );
}

/** Appointments to choose from; choosing one books or moves in one step. */
export function BookConference({
  slot,
  learner,
  refresh,
  onDone,
}: {
  slot: ConferenceSlot;
  learner: { personId: string; name: string };
  refresh: readonly (() => Promise<void>)[];
  onDone: () => void;
}) {
  const { client, headers } = useScopedSdk();
  const booking = useSdkMutation<unknown>();
  return (
    <Stack gap="relaxed">
      <RecordFacts
        columns={1}
        items={[
          { label: 'Conference', value: slot.title },
          { label: 'Time', value: conferenceWhen(slot) },
          { label: 'Learner', value: learner.name },
        ]}
      />
      <MutationNotice
        error={booking.error}
        refreshError={booking.refreshError}
        {...(booking.accepted ? { accepted: 'Conference booked.' } : {})}
      />
      <span>
        {booking.accepted ? (
          <Button type="button" onClick={onDone}>
            Done
          </Button>
        ) : (
          <Button
            type="button"
            loading={booking.pending}
            onClick={() =>
              void booking.execute(
                async (idempotencyKey) =>
                  unwrap(
                    await client.POST('/api/v1/conference-bookings', {
                      headers,
                      body: {
                        slotId: slot.id,
                        learnerId: learner.personId,
                        idempotencyKey,
                      },
                    }),
                  ),
                {
                  intent: `${slot.id}:${learner.personId}`,
                  refresh,
                },
              )
            }
          >
            Confirm booking
          </Button>
        )}
      </span>
    </Stack>
  );
}

function MoveConference({
  booking,
  refresh,
  onMoved,
}: {
  booking: ConferenceBooking;
  refresh: readonly (() => Promise<void>)[];
  onMoved: () => void;
}) {
  const { client, headers } = useScopedSdk();
  const [slotId, setSlotId] = useState('');
  const slots = useConferenceSlots(booking.learnerId);
  const move = useSdkMutation<unknown>();
  const options = availableSlots(slots.data?.items ?? [], booking.seriesId);
  const view = queryView(slots, 'Loading other times.');
  return (
    <Stack>
      {view.kind === 'error' ? (
        <Notice tone="danger">{view.message}</Notice>
      ) : (
        <Field label="New time">
          <Select
            value={slotId}
            disabled={move.pending || !options.length}
            onChange={(event) => setSlotId(event.target.value)}
          >
            <option value="">
              {view.kind === 'loading'
                ? 'Loading times'
                : options.length
                  ? 'Select a time'
                  : 'No other time is available'}
            </option>
            {options.map((slot) => (
              <option key={slot.id} value={slot.id}>
                {conferenceWhen(slot)}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <MutationNotice error={move.error} refreshError={move.refreshError} />
      <span>
        <Button
          type="button"
          disabled={!slotId}
          loading={move.pending}
          onClick={() =>
            void move.execute(
              async (idempotencyKey) =>
                unwrap(
                  await client.POST(
                    '/api/v1/conference-bookings/{bookingId}/replacement',
                    {
                      headers,
                      params: { path: { bookingId: booking.id } },
                      body: {
                        slotId,
                        learnerId: booking.learnerId,
                        idempotencyKey,
                      },
                    },
                  ),
                ),
              {
                intent: `${booking.id}:${slotId}`,
                refresh: [...refresh, slots.refetch],
                onAccepted: onMoved,
              },
            )
          }
        >
          Move conference
        </Button>
      </span>
    </Stack>
  );
}

function StaffConference({
  booking,
  refresh,
}: {
  booking: ConferenceBooking;
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  const notes = useConferenceNotes(booking.id);
  return (
    <>
      <Panel title="Prepare">
        <OperationForm
          compact
          draftKey={`prepare:${booking.id}`}
          fields={[
            {
              name: 'body',
              label: 'Preparation note',
              required: true,
              type: 'textarea',
            },
            {
              name: 'visibility',
              label: 'Who can read the preparation',
              required: true,
              type: 'select',
              options: visibilityOptions,
              initialValue: 'staff_private',
            },
          ]}
          submitLabel="Save preparation"
          successLabel="Preparation saved."
          refresh={[notes.refetch]}
          onSubmit={async (values) =>
            unwrap(
              await client.POST(
                '/api/v1/conference-bookings/{bookingId}/preparation',
                {
                  headers,
                  params: { path: { bookingId: booking.id } },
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
      </Panel>
      <Panel title="Record the outcome">
        <OperationForm
          compact
          draftKey={`outcome:${booking.id}`}
          fields={[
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
              label: 'Who can read the outcome',
              required: true,
              type: 'select',
              options: visibilityOptions,
              initialValue: 'staff_private',
            },
            {
              name: 'followUpTitle',
              label: 'Follow-up',
              description: 'Added to the learner’s support plan.',
            },
          ]}
          submitLabel="Record outcome"
          successLabel="Outcome recorded."
          refresh={[...refresh, notes.refetch]}
          onSubmit={async (values) => {
            const followUp = formText(values['followUpTitle']).trim();
            return unwrap(
              await client.POST(
                '/api/v1/conference-bookings/{bookingId}/completion',
                {
                  headers,
                  params: { path: { bookingId: booking.id } },
                  body: {
                    outcome: formText(values['outcome']) as 'held' | 'no_show',
                    note: formText(values['note']),
                    visibility: formText(values['visibility']) as
                      'staff_private' | 'authorized_participants',
                    ...(followUp ? { followUp: { title: followUp } } : {}),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                },
              ),
            );
          }}
        />
      </Panel>
    </>
  );
}

/** One conference: when and for whom, its notes, and what the person may do. */
export function ConferenceDetails({
  booking,
  learnerName,
  organizes,
  attends,
  refresh,
  onClose,
}: {
  booking: ConferenceBooking;
  learnerName: string;
  /** The account organizes the series. */
  organizes: boolean;
  /** The booking is for the account's child, or the account itself. */
  attends: boolean;
  refresh: readonly (() => Promise<void>)[];
  onClose: () => void;
}) {
  const { client, headers } = useScopedSdk();
  const [moving, setMoving] = useState(false);
  const booked = booking.state === 'booked';
  return (
    <Stack gap="relaxed">
      <RecordFacts
        columns={1}
        items={[
          { label: 'Time', value: conferenceWhen(booking) },
          { label: 'Learner', value: learnerName },
          { label: 'Booking', value: conferenceStatus(booking.state).label },
        ]}
      />
      <span>
        <RecordMessageLink record={{ kind: 'conference', id: booking.id }}>
          {organizes ? 'Message about this meeting' : 'Message the organizer'}
        </RecordMessageLink>
      </span>
      {booked && attends ? (
        moving ? (
          <MoveConference
            booking={booking}
            refresh={refresh}
            onMoved={onClose}
          />
        ) : (
          <Stack>
            <span>
              <Button type="button" onClick={() => setMoving(true)}>
                Change the time
              </Button>
            </span>
            <span>
              <ConfirmedCommand
                label="Cancel conference"
                spec={{
                  title: 'Cancel this conference?',
                  description: `${booking.title}, ${conferenceWhen(booking)}. The time becomes available to other families.`,
                  confirmLabel: 'Cancel conference',
                  destructive: true,
                  accepted: 'Conference cancelled.',
                  refresh,
                  run: async () =>
                    unwrap(
                      await client.POST(
                        '/api/v1/conference-bookings/{bookingId}/cancellation',
                        {
                          headers,
                          params: { path: { bookingId: booking.id } },
                        },
                      ),
                    ),
                }}
              />
            </span>
          </Stack>
        )
      ) : null}
      {booked && organizes ? (
        <StaffConference booking={booking} refresh={refresh} />
      ) : null}
      <ConferenceNotes bookingId={booking.id} />
    </Stack>
  );
}
