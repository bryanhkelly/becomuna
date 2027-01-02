import type { paths } from '@becomuna/sdk';
import { askAppointmentWords, type AskAction, type AskAnswer } from './ask.js';
import type { EventGuest } from './event-guest-text.js';
import { viewerTimeZone } from './format.js';
import {
  localDateTimeInput,
  type ProposedChange,
} from './personal-calendar.js';
import { calendarEntryPath } from './calendar-navigation.js';

export type Appointment =
  paths['/api/v1/me/calendar/events/{eventId}']['get']['responses'][200]['content']['application/json'];
export type Reply = 'accepted' | 'tentative' | 'declined';
type Times = { startsAt: string; endsAt: string };

/** Something the person may do with one appointment that is already there. */
export interface AppointmentChange {
  kind: Exclude<AskAction['kind'], 'add_appointment'>;
  eventId: string;
  /** When it was, as the answer read it. */
  from: { startsAt: string; endsAt?: string };
  timeZone: string;
  /** The new time of a move, when the answer has one. */
  to?: Times;
  /** The reply the person asked for. */
  response?: Reply;
}

export interface AppointmentChoice {
  eventId: string;
  title: string;
  when: string;
  actions: { label: string; change: AppointmentChange }[];
}

const replyLabels: Record<Reply, string> = {
  accepted: 'Accept',
  tentative: 'Maybe',
  declined: 'Decline',
};
export const replies = (['accepted', 'tentative', 'declined'] as const).map(
  (value) => ({ value, label: replyLabels[value] }),
);

/** A start and an end as one line, such as "Friday, January 8, 2027, 9:00 AM". */
export function whenWords(times: Times, timeZone: string): string {
  const { day, time } = askAppointmentWords({ title: '', ...times, timeZone });
  return `${day}, ${time}`;
}

function labelled(change: AppointmentChange): AppointmentChoice['actions'] {
  if (change.kind === 'move_appointment') return [{ label: 'Move', change }];
  if (change.kind === 'cancel_appointment')
    return [{ label: 'Cancel', change }];
  const { response } = change;
  return response
    ? [{ label: replyLabels[response], change }]
    : (['accepted', 'declined'] as const).map((value) => ({
        label: replyLabels[value],
        change: { ...change, response: value },
      }));
}

/** What the answer offers to do with the one appointment it found. */
export function offeredChange({
  action,
}: AskAnswer): AppointmentChange | undefined {
  const [only, ...others] = offeredChanges(action);
  return others.length ? undefined : only?.change;
}

function offeredChanges(action: AskAnswer['action']) {
  if (!action || action.kind === 'add_appointment') return [];
  const { kind } = action;
  return action.found.map(
    ({ eventId, title, startsAt, endsAt, timeZone, to, response }) => ({
      title,
      change: {
        kind,
        eventId,
        from: { startsAt, endsAt },
        timeZone,
        ...(to ? { to } : {}),
        ...(response ? { response } : {}),
      } satisfies AppointmentChange,
    }),
  );
}

/**
 * The appointments an answer lists, each with what the person could do with it
 * when it was read: the ones to choose from, or the ones it names.
 */
export function appointmentChoices(answer: AskAnswer): AppointmentChoice[] {
  const offers = offeredChanges(answer.action);
  if (offers.length) {
    return offers.length < 2
      ? []
      : offers.map(({ title, change }) => ({
          eventId: change.eventId,
          title,
          when: startWords(change.from.startsAt, change.timeZone),
          actions: labelled(change),
        }));
  }
  const timeZone = viewerTimeZone();
  const { records } = answer;
  return records.flatMap(({ id, title, startsAt, actions }, index) => {
    const isRepeated = records.findIndex((record) => record.id === id) < index;
    if (!id || !startsAt || !actions.length || isRepeated) return [];
    return [
      {
        eventId: id,
        title,
        when: startWords(startsAt, timeZone),
        actions: actions.flatMap((kind) =>
          kind === 'add_appointment'
            ? []
            : labelled({ kind, eventId: id, from: { startsAt }, timeZone }),
        ),
      },
    ];
  });
}

const startWords = (startsAt: string, timeZone: string) => {
  const { day, time } = askAppointmentWords({
    title: '',
    startsAt,
    endsAt: startsAt,
    timeZone,
  });
  return `${day}, ${time.split(' to ')[0] ?? ''}`;
};

const people = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;
const shown = 5;
const names = (list: readonly string[]) =>
  list.length > shown
    ? `${list.slice(0, shown).join(', ')} and ${list.length - shown} more`
    : list.join(', ');

/**
 * Whom a move or cancellation reaches, from the people and outside guests the
 * calendar has. It follows what the server does: an invitee who has not
 * declined gets a notice; a move emails every guest and asks for replies again;
 * a cancellation emails only guests whose invitation went out.
 */
export function whoIsAffected(
  kind: 'move_appointment' | 'cancel_appointment',
  event: Appointment,
  guests: readonly EventGuest[],
  canEmail: boolean,
): string[] {
  const moves = kind === 'move_appointment';
  const invitees = event.participants.filter(
    ({ role }) => role !== 'organizer',
  );
  const told = invitees.filter((item) => item.responseState !== 'declined');
  const declined = invitees.filter((item) => item.responseState === 'declined');
  const unreached = guests.filter(
    (item) => item.emailState === 'not_delivered',
  );
  const waiting = moves
    ? []
    : guests.filter(({ emailState }) =>
        ['waiting', 'queued'].includes(emailState),
      );
  const emailed = guests.filter(
    (item) => !unreached.includes(item) && !waiting.includes(item),
  );
  const named = (list: typeof invitees) =>
    names(list.map(({ personName }) => personName));
  const addressed = (list: readonly EventGuest[]) =>
    names(list.map(({ email }) => email));
  const lines: string[] = [];
  if (told.length)
    lines.push(
      `${people(told.length, 'person gets', 'people get')} a notice in Becomuna${moves ? ' and can reply again' : ''}: ${named(told)}.`,
    );
  if (declined.length)
    lines.push(
      `${people(declined.length, 'person', 'people')} declined and will not be told: ${named(declined)}.`,
    );
  if (emailed.length)
    lines.push(
      canEmail
        ? `${people(emailed.length, 'outside guest gets', 'outside guests get')} an email: ${addressed(emailed)}.`
        : `Becomuna can’t send email right now. Tell ${people(emailed.length, 'outside guest', 'outside guests')} yourself: ${addressed(emailed)}.`,
    );
  if (waiting.length)
    lines.push(
      `${people(waiting.length, 'outside guest has', 'outside guests have')} not been emailed yet and will get no email: ${addressed(waiting)}.`,
    );
  if (unreached.length)
    lines.push(
      `Email has not reached ${people(unreached.length, 'outside guest', 'outside guests')}. Tell them yourself: ${addressed(unreached)}.`,
    );
  return lines.length ? lines : ['Nobody else is invited, so nobody is told.'];
}

const same = (one: string, other: string) =>
  Date.parse(one) === Date.parse(other);
export const isAt = (event: Appointment, { startsAt, endsAt }: Times) =>
  same(event.startsAt, startsAt) && same(event.endsAt, endsAt);

export type ChangeState =
  /** It can be done now. */
  | 'ready'
  /** The calendar already has it so. */
  | 'done'
  /** It is not as the answer read it. */
  | 'changed'
  /** The new time has passed. */
  | 'past'
  | 'cancelled'
  | 'over'
  /** The person has another part in it than the one this needs. */
  | 'not_allowed';

/** Where the appointment stands for this change, as the calendar has it now. */
export function changeState(
  { kind, from, to, response }: AppointmentChange,
  event: Appointment,
  personId: string | undefined,
  now = Date.now(),
): ChangeState {
  const self = event.participants.find((item) => item.personId === personId);
  const cancels = kind === 'cancel_appointment';
  if (event.state === 'cancelled') return cancels ? 'done' : 'cancelled';
  const isAllowed =
    kind === 'reply_to_invitation'
      ? self?.role === 'invitee'
      : event.organizerPersonId === personId;
  if (!isAllowed) return 'not_allowed';
  if (to && isAt(event, to)) return 'done';
  if (Date.parse(event.endsAt) <= now) return 'over';
  if (response && self?.responseState === response) return 'done';
  if (
    !same(event.startsAt, from.startsAt) ||
    (from.endsAt && !same(event.endsAt, from.endsAt))
  )
    return 'changed';
  return to && Date.parse(to.startsAt) <= now ? 'past' : 'ready';
}

/** The calendar's own form for an appointment, with a new time when given. */
export function changeFormLocation(
  eventId: string,
  startsAt: string,
  to?: Times,
): { path: string; state: { change: ProposedChange } } {
  return {
    path: `${calendarEntryPath(`personal:${eventId}`)}?date=${localDateTimeInput(startsAt).slice(0, 10)}`,
    state: {
      change: {
        eventId,
        ...(to
          ? {
              to: {
                start: localDateTimeInput(to.startsAt),
                end: localDateTimeInput(to.endsAt),
              },
            }
          : {}),
      },
    },
  };
}
