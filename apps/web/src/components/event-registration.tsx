import { Button, Notice, Stack } from '@becomuna/brentwood';
import { useApiContext } from '../lib/api-context.js';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { useSdkQuery } from '../lib/query.js';
import { EventGuestForm } from './public-contact-forms.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

/** Register for a published public or members event, or cancel that
 * registration. Someone without an account signs up with an email address. */
export function EventRegistration({
  eventId,
  eventTitle,
  onChanged,
}: {
  eventId: string;
  eventTitle: string;
  onChanged?: () => void;
}) {
  const { client, context } = useApiContext();
  const signedIn = Boolean(context.accessToken);
  const registration = useSdkQuery(
    `organization-event-registration:${eventId}:${signedIn ? 'in' : 'out'}`,
    async (signal) => {
      if (!signedIn) return null;
      return unwrap(
        await client.GET('/api/v1/organization-events/{eventId}/registration', {
          signal,
          params: { path: { eventId } },
        }),
      );
    },
  );
  const change = useSdkMutation<unknown>();
  if (!signedIn) {
    return <EventGuestForm eventId={eventId} eventTitle={eventTitle} />;
  }
  if (registration.error) {
    return (
      <Notice tone="attention">
        {requestErrorMessage(
          registration.error,
          'Registration is unavailable for this event.',
        )}
      </Notice>
    );
  }
  const state = registration.data?.state;
  return (
    <Stack>
      {registration.data &&
      !registration.data.canRegister &&
      state !== 'registered' ? (
        <Notice tone="info">This event is not open for registration.</Notice>
      ) : null}
      {state === 'registered' ? (
        <Notice tone="success">You are registered for this event.</Notice>
      ) : null}
      {state === 'cancelled' ? (
        <Notice tone="info">Your registration was cancelled.</Notice>
      ) : null}
      {change.error ? (
        <Notice tone="danger">
          {requestErrorMessage(change.error, 'The registration was not saved.')}
        </Notice>
      ) : null}
      {state === 'registered' ? (
        <Button
          type="button"
          variant="outline"
          disabled={change.pending}
          loading={change.pending}
          onClick={() =>
            void change.execute(
              async () =>
                unwrap(
                  await client.DELETE(
                    '/api/v1/organization-events/{eventId}/registration',
                    { params: { path: { eventId } } },
                  ),
                ),
              {
                intent: `${eventId}:cancel`,
                refresh: [registration.refetch],
                onAccepted: onChanged,
              },
            )
          }
        >
          Cancel registration
        </Button>
      ) : registration.data?.canRegister ? (
        <Button
          type="button"
          disabled={change.pending || registration.loading}
          loading={change.pending}
          onClick={() =>
            void change.execute(
              async () =>
                unwrap(
                  await client.POST(
                    '/api/v1/organization-events/{eventId}/registration',
                    { params: { path: { eventId } } },
                  ),
                ),
              {
                intent: `${eventId}:register`,
                refresh: [registration.refetch],
                onAccepted: onChanged,
              },
            )
          }
        >
          Register
        </Button>
      ) : null}
    </Stack>
  );
}
