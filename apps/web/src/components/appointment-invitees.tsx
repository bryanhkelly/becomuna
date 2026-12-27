import { guestStatus } from '../lib/event-guest-text.js';
import { useEventGuests } from '../lib/event-guests.js';
import { unwrap } from '../lib/api.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { InviteePicker, type Invitee } from './invitee-picker.js';

/**
 * Add or remove invitees on an appointment that already exists. The organizer
 * uses this from the calendar panel and the appointment page.
 */
export function AppointmentInvitees({
  eventId,
  invitees,
  disabled = false,
  refresh,
}: {
  eventId: string;
  invitees: readonly Invitee[];
  disabled?: boolean;
  refresh: () => Promise<void>;
}) {
  const { client } = useScopedSdk();
  const invite = useSdkMutation<unknown>();
  const remove = useSdkMutation<unknown>();
  const guests = useEventGuests(eventId, refresh);
  const pending =
    disabled || invite.pending || remove.pending || guests.pending;

  return (
    <div className="page-stack">
      <InviteePicker
        value={invitees}
        disabled={pending}
        guests={guests.guests.map((guest) => ({
          key: guest.id,
          email: guest.email,
          status: guestStatus(guest),
        }))}
        onInviteEmail={guests.invite}
        onRemoveGuest={guests.remove}
        onChange={(next) => {
          const added = next.find(
            (person) =>
              !invitees.some((current) => current.personId === person.personId),
          );
          const removed = invitees.find(
            (person) =>
              !next.some((candidate) => candidate.personId === person.personId),
          );
          if (added && !invite.pending) {
            void invite.execute(
              async () =>
                unwrap(
                  await client.POST(
                    '/api/v1/me/calendar/events/{eventId}/invitees',
                    {
                      params: { path: { eventId } },
                      body: { personId: added.personId },
                    },
                  ),
                ),
              { refresh: [refresh] },
            );
          } else if (removed && !remove.pending) {
            void remove.execute(
              async () =>
                unwrap(
                  await client.POST(
                    '/api/v1/me/calendar/events/{eventId}/invitees/{personId}/removal',
                    {
                      params: {
                        path: { eventId, personId: removed.personId },
                      },
                    },
                  ),
                ),
              { refresh: [refresh] },
            );
          }
        }}
      />
      {invite.error instanceof Error ? <p>{invite.error.message}</p> : null}
      {remove.error instanceof Error ? <p>{remove.error.message}</p> : null}
      {guests.error instanceof Error ? <p>{guests.error.message}</p> : null}
    </div>
  );
}
