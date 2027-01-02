import {
  Button,
  Inline,
  Link,
  Notice,
  Stack,
  Surface,
  Typography,
} from '@becomuna/brentwood';
import { Link as RouterLink } from 'react-router-dom';
import { unwrap } from '../../lib/api.js';
import { ApiRequestError, requestErrorMessage } from '../../lib/api-error.js';
import {
  refreshAccountCalendar,
  refreshAppointment,
  useAppointment,
} from '../../lib/appointment-editor.js';
import { askAppointmentWords, type AskAppointment } from '../../lib/ask.js';
import { useAskAction } from '../../lib/ask-resources.js';
import { localDateTimeInput } from '../../lib/personal-calendar.js';
import { isPersonalContext } from '../../lib/personal-context.js';
import { recordPath } from '../../lib/record-routes.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../../lib/use-sdk-mutation.js';
import { useGuardedNavigate } from '../unsaved-changes-guard.js';

const isMissing = (error: unknown) =>
  error instanceof ApiRequestError && error.body?.code === 'not_found';

/**
 * An appointment Ask understood. Only the person's own button adds it, through
 * the calendar's command, and it reads as added only when the calendar has it.
 */
export function AppointmentOffer({ offer }: { offer: AskAppointment }) {
  const { eventId } = offer;
  const { client, scopeKey, session } = useScopedSdk();
  const navigate = useGuardedNavigate();
  const adds = useAskAction('add_appointment');
  const saved = useAppointment(eventId);
  const adding = useSdkMutation<NonNullable<typeof saved.data>>();
  const event = saved.data;
  const words = askAppointmentWords(
    event ? { ...event, timeZone: event.timezone } : offer,
  );
  const isPast = Date.parse(offer.startsAt) <= Date.now();
  const canAdd = !event && isMissing(saved.error);

  function add() {
    void adding
      .execute(
        async () =>
          unwrap(
            await client.PUT('/api/v1/me/calendar/events/{eventId}', {
              params: { path: { eventId } },
              body: {
                title: offer.title,
                startsAt: offer.startsAt,
                endsAt: offer.endsAt,
                timezone: offer.timeZone,
                inviteePersonIds: [],
              },
            }),
          ),
        {
          onAccepted: saved.setData,
          refresh: [() => refreshAccountCalendar(scopeKey)],
        },
      )
      .then(async (added) => {
        // Without an answer it may still have been added: the calendar says.
        if (!added) await refreshAppointment(scopeKey, eventId);
      })
      // A read that fails shows on the card itself.
      .catch(() => undefined);
  }
  function change() {
    const start = localDateTimeInput(offer.startsAt);
    const query = new URLSearchParams({ date: start.slice(0, 10), start });
    navigate(`/calendar/new?${query.toString()}`, {
      appointment: {
        eventId,
        title: offer.title,
        end: localDateTimeInput(offer.endsAt),
      },
    });
  }

  return (
    <Surface tone="subtle" padding="standard">
      <Stack>
        <Stack gap="compact">
          <Typography as="p" variant="subheading">
            {words.title}
          </Typography>
          <Typography as="p">{words.day}</Typography>
          <Typography as="p">{words.time}</Typography>
          <Typography as="p" variant="caption" tone="muted">
            {words.zone}
          </Typography>
        </Stack>
        {event ? (
          <>
            <Notice
              tone={event.state === 'scheduled' ? 'success' : 'attention'}
              announcement="polite"
            >
              {event.state === 'scheduled'
                ? 'This is on your calendar.'
                : 'This was on your calendar and is now cancelled.'}
            </Notice>
            <Link asChild variant="inline">
              <RouterLink to={recordPath({ kind: 'personal-event', eventId })}>
                Open appointment
              </RouterLink>
            </Link>
          </>
        ) : !isPersonalContext(session) ? (
          <Typography as="p" tone="muted">
            Go back to your own account to add this.
          </Typography>
        ) : saved.error && !canAdd ? (
          <>
            <Notice tone="attention">
              Ask could not check whether this is on your calendar.{' '}
              {requestErrorMessage(saved.error, 'Try again.')}
            </Notice>
            <Inline>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void saved.refetch().catch(() => undefined)}
              >
                Try again
              </Button>
            </Inline>
          </>
        ) : (
          <>
            {adding.error != null && !saved.loading && (
              <Notice tone="danger" announcement="assertive">
                The appointment was not added.{' '}
                {adding.error instanceof ApiRequestError && adding.error.body
                  ? requestErrorMessage(adding.error)
                  : 'The connection was lost. Try again.'}
              </Notice>
            )}
            {isPast && (
              <Typography as="p" tone="muted">
                This time has passed. Choose another with Change details.
              </Typography>
            )}
            <Inline gap="compact">
              {!isPast && adds && (
                <Button
                  type="button"
                  size="sm"
                  loading={adding.pending}
                  disabled={!canAdd}
                  onClick={add}
                >
                  {adds.button}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!canAdd || adding.pending}
                onClick={change}
              >
                Change details
              </Button>
            </Inline>
          </>
        )}
      </Stack>
    </Surface>
  );
}
