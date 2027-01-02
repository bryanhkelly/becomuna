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
  useAppointment,
  useAppointmentSeries,
} from '../../lib/appointment-editor.js';
import {
  changeFormLocation,
  changeState,
  isAt,
  replies,
  whenWords,
  whoIsAffected,
  type Appointment,
  type AppointmentChange,
  type ChangeState,
  type Reply,
} from '../../lib/ask-appointments.js';
import { useAskAction } from '../../lib/ask-resources.js';
import { timeZoneLabel } from '../../lib/calendar-time.js';
import type { EventGuest } from '../../lib/event-guest-text.js';
import { useOutsideGuests } from '../../lib/event-guests.js';
import { isPersonalContext } from '../../lib/personal-context.js';
import { recordPath } from '../../lib/record-routes.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../../lib/use-sdk-mutation.js';
import { useGuardedNavigate } from '../unsaved-changes-guard.js';

/** The calendar has something else than the person was shown. */
class ChangedMeanwhile extends Error {}

const problems: Partial<Record<ChangeState, string>> = {
  cancelled: 'This appointment is cancelled, so it can’t be changed.',
  over: 'This appointment is over, so it can’t be changed here.',
  not_allowed: 'Only the person who made this appointment can change it.',
  past: 'The new time has passed. Choose another one.',
};

/**
 * Moves, cancels or answers one appointment. It shows the appointment and the
 * people on it as the calendar has them now, reads both again when the button
 * is pressed, and does nothing when they are no longer what was shown. What it
 * says afterwards is what the calendar answers.
 */
export function AppointmentAction({
  change,
  onClose,
}: {
  change: AppointmentChange;
  onClose?: () => void;
}) {
  const { kind, eventId, timeZone, to, from, response } = change;
  const { client, scopeKey, session } = useScopedSdk();
  const personId = session?.actor.personId;
  const navigate = useGuardedNavigate();
  const skill = useAskAction(kind);
  const saved = useAppointment(eventId);
  const event = saved.data;
  const isReply = kind === 'reply_to_invitation';
  const organizes = event !== undefined && event.organizerPersonId === personId;
  const guests = useOutsideGuests(organizes && !isReply ? eventId : null);
  const series = useAppointmentSeries(eventId);
  const command = useSdkMutation<Appointment>();
  const path = { params: { path: { eventId } } };

  const affected = (current: Appointment, outside: readonly EventGuest[]) =>
    isReply
      ? []
      : whoIsAffected(
          kind,
          current,
          outside,
          !skill?.missing.includes('email'),
        );
  /** Everything on the card that the person decides by. */
  const seen = (current: Appointment, outside: readonly EventGuest[]) =>
    JSON.stringify([
      current.title,
      current.startsAt,
      current.endsAt,
      current.state,
      affected(current, outside),
    ]);

  /** Runs a command only on what the card shows; `isDone` needs no second one. */
  function press(
    intent: string,
    isDone: (current: Appointment) => boolean,
    run: (current: Appointment) => Promise<Appointment>,
  ) {
    if (!event) return;
    const shown = seen(event, guests.data ?? []);
    void command
      .execute(
        async () => {
          const current = unwrap(
            await client.GET('/api/v1/me/calendar/events/{eventId}', path),
          );
          // An earlier press whose answer was lost.
          if (isDone(current)) return current;
          const outside =
            isReply || current.organizerPersonId !== personId
              ? []
              : unwrap(
                  await client.GET(
                    '/api/v1/calendar-events/{eventId}/guests',
                    path,
                  ),
                ).items;
          if (seen(current, outside) !== shown) {
            saved.setData(current);
            guests.setData(outside);
            throw new ChangedMeanwhile();
          }
          return run(current);
        },
        {
          intent,
          onAccepted: saved.setData,
          refresh: [
            saved.refetch,
            guests.refetch,
            () => refreshAccountCalendar(scopeKey),
          ],
        },
      )
      .then(async (done) => {
        // Without an answer it may still have been done: the calendar says.
        if (!done) await saved.refetch();
      })
      // A read that fails shows on the card itself.
      .catch(() => undefined);
  }
  const moveTo = (
    intent: string,
    target: { startsAt: string; endsAt: string },
  ) =>
    press(
      intent,
      (current) => isAt(current, target),
      async (current) =>
        unwrap(
          await client.POST('/api/v1/me/calendar/events/{eventId}/change', {
            ...path,
            body: {
              expectedStartsAt: current.startsAt,
              expectedEndsAt: current.endsAt,
              title: current.title,
              startsAt: target.startsAt,
              endsAt: target.endsAt,
            },
          }),
        ),
    );
  const cancel = () =>
    press(
      'cancel',
      (current) => current.state === 'cancelled',
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/me/calendar/events/{eventId}/cancellation',
            path,
          ),
        ),
    );
  const answer = (value: Reply) =>
    press(
      `reply:${value}`,
      (current) => replyOf(current) === value,
      async () =>
        unwrap(
          await client.PUT('/api/v1/me/calendar/events/{eventId}/response', {
            ...path,
            body: { response: value },
          }),
        ),
    );
  const replyOf = (current: Appointment) =>
    current.participants.find((item) => item.personId === personId)
      ?.responseState;

  const close = onClose && (
    <Button type="button" size="sm" variant="ghost" onClick={onClose}>
      Close
    </Button>
  );
  const card = (content: React.ReactNode) => (
    <Surface tone="subtle" padding="standard">
      <Stack>{content}</Stack>
    </Surface>
  );
  if (!isPersonalContext(session))
    return card(
      <Typography as="p" tone="muted">
        Go back to your own account to change your appointments.
      </Typography>,
    );
  const readError = saved.error ?? guests.error;
  if (readError != null && !command.pending) {
    const isGone =
      saved.error instanceof ApiRequestError &&
      saved.error.body?.code === 'not_found';
    return card(
      <>
        <Notice tone="attention">
          {isGone
            ? 'This appointment is not on your calendar any more.'
            : `Ask could not read this appointment. ${requestErrorMessage(readError, 'Try again.')}`}
        </Notice>
        <Inline gap="compact">
          {!isGone && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                void saved.refetch().catch(() => undefined);
                void guests.refetch().catch(() => undefined);
              }}
            >
              Try again
            </Button>
          )}
          {close}
        </Inline>
      </>,
    );
  }
  if (!event || !skill || (organizes && !isReply && !guests.data))
    return card(
      <>
        <Typography as="p" tone="muted">
          Reading your calendar…
        </Typography>
        {close && <Inline>{close}</Inline>}
      </>,
    );

  const now = changeState(change, event, personId);
  // A reply other than the one proposed is as much an answer.
  const state = isReply && command.accepted && now === 'ready' ? 'done' : now;
  const who = affected(event, guests.data ?? []);
  const hasOthers =
    event.participants.length > 1 || (guests.data ?? []).length > 0;
  const isOpen = state === 'ready' || state === 'changed';
  // A move needs its new time; until then there is nothing to confirm.
  const canPress =
    kind === 'move_appointment'
      ? state === 'ready' && to !== undefined
      : isOpen;
  const reply = replyOf(event);
  const repliedWith = replies.find(({ value }) => value === reply)?.label;
  const organizer = event.participants.find(
    ({ role }) => role === 'organizer',
  )?.personName;
  const canMoveBack =
    state === 'done' &&
    to &&
    from.endsAt &&
    skill.canUndo &&
    Date.parse(from.startsAt) > Date.now()
      ? { startsAt: from.startsAt, endsAt: from.endsAt }
      : undefined;
  const problem =
    command.error instanceof ChangedMeanwhile
      ? 'This appointment changed just now, so nothing was done. Check it again first.'
      : command.error != null && state !== 'done'
        ? `That did not go through. ${
            command.error instanceof ApiRequestError && command.error.body
              ? requestErrorMessage(command.error)
              : 'The connection was lost. Try again.'
          }`
        : undefined;
  const movesOn = kind === 'move_appointment' && isOpen && to;

  return card(
    <>
      <Stack gap="compact">
        <Typography as="p" variant="subheading">
          {event.title}
        </Typography>
        <Typography as="p">
          {movesOn && 'Now: '}
          {whenWords(event, timeZone)}
        </Typography>
        {movesOn && state === 'ready' && (
          <Typography as="p" weight="strong">
            New: {whenWords(to, timeZone)}
          </Typography>
        )}
        <Typography as="p" variant="caption" tone="muted">
          {timeZoneLabel(timeZone)}
        </Typography>
      </Stack>
      {isOpen && (
        <Stack gap="compact">
          {(canPress ? who : []).map((line) => (
            <Typography as="p" key={line}>
              {line}
            </Typography>
          ))}
          {isReply && repliedWith && (
            <Typography as="p">Your reply so far: {repliedWith}.</Typography>
          )}
          {isReply && organizer && (
            <Typography as="p">
              {organizer} sees your reply on the appointment. No message is
              sent.
            </Typography>
          )}
          {series.data && (
            <Typography as="p">
              This appointment repeats. Only this one date is included.{' '}
              <Link asChild variant="inline">
                <RouterLink
                  to={recordPath({ kind: 'personal-event', eventId })}
                >
                  Open it in Calendar for the others
                </RouterLink>
              </Link>
            </Typography>
          )}
        </Stack>
      )}
      {state === 'changed' && !problem && (
        <Notice tone="attention">
          {to
            ? 'This appointment changed after Ask answered, so that offer no longer fits.'
            : 'The time changed after Ask answered. Check that this is still what you want.'}
        </Notice>
      )}
      {state === 'done' && (
        <Notice tone="success" announcement="polite">
          {isReply
            ? `Your reply is “${repliedWith ?? ''}”. You can change it here.`
            : kind === 'cancel_appointment'
              ? 'This appointment is cancelled.'
              : 'This appointment is at its new time.'}
        </Notice>
      )}
      {problems[state] && <Notice tone="attention">{problems[state]}</Notice>}
      {problem && (
        <Notice tone="danger" announcement="assertive">
          {problem}
        </Notice>
      )}
      {canPress && (
        <Typography as="p" variant="caption" tone="muted">
          {[skill.confirm, !skill.canUndo && 'This can’t be undone.']
            .filter(Boolean)
            .join(' ')}
        </Typography>
      )}
      <Inline gap="compact">
        {kind === 'move_appointment' && canPress && to && (
          <Button
            type="button"
            size="sm"
            loading={command.pending}
            onClick={() => moveTo('move', to)}
          >
            {skill.button}
          </Button>
        )}
        {kind === 'move_appointment' && (isOpen || state === 'past') && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={command.pending}
            onClick={() => {
              const form = changeFormLocation(
                eventId,
                event.startsAt,
                state === 'past' ? undefined : to,
              );
              navigate(form.path, form.state);
            }}
          >
            {to ? 'Change details' : 'Choose a new time'}
          </Button>
        )}
        {kind === 'cancel_appointment' && isOpen && (
          <Button
            type="button"
            size="sm"
            variant="destructive"
            loading={command.pending}
            onClick={cancel}
          >
            {skill.button}
          </Button>
        )}
        {isReply &&
          (isOpen || state === 'done') &&
          replies.map(({ value, label }) =>
            value === reply ? null : (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={
                  value === response && state !== 'done' ? 'default' : 'outline'
                }
                disabled={command.pending}
                onClick={() => answer(value)}
              >
                {label}
              </Button>
            ),
          )}
        {canMoveBack && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            loading={command.pending}
            onClick={() => moveTo('move-back', canMoveBack)}
          >
            Move it back
          </Button>
        )}
        {close}
      </Inline>
      {canMoveBack && hasOthers && (
        <Typography as="p" variant="caption" tone="muted">
          If you move it back, everyone invited is told again.
        </Typography>
      )}
    </>,
  );
}
