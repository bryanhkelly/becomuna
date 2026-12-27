import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import { useSdkMutation } from './use-sdk-mutation.js';

/** Outside guests of one event the person organizes. */
export function useEventGuests(
  eventId: string | null,
  refreshInvitees: () => Promise<void>,
) {
  const { client, scopeKey } = useScopedSdk();
  const guests = useSdkQuery(
    `${scopeKey}:event-guests:${eventId ?? 'none'}`,
    async (signal) => {
      if (!eventId) return [];
      return unwrap(
        await client.GET('/api/v1/calendar-events/{eventId}/guests', {
          signal,
          params: { path: { eventId } },
        }),
      ).items;
    },
  );
  const change = useSdkMutation<unknown>();
  return {
    guests: guests.data ?? [],
    pending: change.pending,
    error: change.error ?? guests.error,
    invite: (email: string) => {
      if (!eventId || change.pending) return;
      void change.execute(
        async () =>
          unwrap(
            await client.POST('/api/v1/calendar-events/{eventId}/guests', {
              params: { path: { eventId } },
              body: { email },
            }),
          ),
        {
          intent: `${eventId}:invite:${email}`,
          // An address we know invites that person, so read both lists.
          refresh: [guests.refetch, refreshInvitees],
        },
      );
    },
    remove: (guestId: string) => {
      if (!eventId || change.pending) return;
      void change.execute(
        async () =>
          unwrap(
            await client.DELETE(
              '/api/v1/calendar-events/{eventId}/guests/{guestId}',
              { params: { path: { eventId, guestId } } },
            ),
          ),
        {
          intent: `${eventId}:remove:${guestId}`,
          refresh: [guests.refetch],
        },
      );
    },
  };
}
