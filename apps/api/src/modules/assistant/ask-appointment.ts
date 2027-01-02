import {
  momentWords,
  saidOf,
  saysDay,
  saysHour,
  saysRepeats,
  startOf,
  weekdaysSaid,
  type AskActionContext,
} from './ask-action.js';
import { askActions, type AskDraft } from './ask-skills.js';
import type { AskAction, AskReference } from './contracts.js';

/**
 * What a proposal about an appointment that is already there means. The model
 * names it only by the key it was given. The rules here decide which of the
 * person's own appointments that is, and ask when it could be another.
 */

export type ChangeDraft = AskDraft<
  'move_appointment' | 'cancel_appointment' | 'reply_to_invitation'
>;

/** An appointment read from the person's own calendar for this question. */
export interface ReadAppointment {
  key: string;
  reference: AskReference;
  endsAt: string;
}

interface Understood {
  texts: string[];
  action: AskAction | null;
  /** Appointments to show with what the person can do with each. */
  about: AskReference[];
}

/** More than this are for the calendar itself. */
const mostChoices = 5;

const small = new Set(['and', 'for', 'from', 'the', 'with', 'your']);
const wordsIn = (text: string) =>
  new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(
      (word) => word.length > 2 && !small.has(word),
    ),
  );

/** A moment's day and time on the person's clock. */
function onClock(at: string, timeZone: string) {
  const part = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(new Date(at))
      .map(({ type, value }) => [type, value]),
  );
  const date = `${part['year']}-${part['month']}-${part['day']}`;
  return {
    date,
    time: `${part['hour']}:${part['minute']}`,
    weekday: new Date(`${date}T00:00:00Z`).getUTCDay(),
  };
}

const startsAtOf = ({ reference }: ReadAppointment) => reference.startsAt ?? '';

/**
 * Every appointment the request may mean: those the model named, and any other
 * that fits the person's words as well, so that the model's choice between two
 * is never taken. A day or an hour the person gave narrows them.
 */
function meant(
  draft: ChangeDraft,
  appointments: readonly ReadAppointment[],
  { asking, timeZone }: AskActionContext,
): ReadAppointment[] {
  const request = asking.join('\n');
  const said = wordsIn(request);
  const named = appointments.filter(({ key }) => draft.records.includes(key));
  const fits = ({ reference }: ReadAppointment) =>
    named.some(({ reference: { title } }) => {
      const shared = [...wordsIn(title)].filter((word) => said.has(word));
      const own = wordsIn(reference.title);
      return (
        title.trim().toLowerCase() === reference.title.trim().toLowerCase() ||
        (shared.length > 0 && shared.every((word) => own.has(word)))
      );
    });
  const on = (item: ReadAppointment) => onClock(startsAtOf(item), timeZone);
  let found = appointments.filter(
    (item) =>
      (named.includes(item) || fits(item)) && item.reference.actions?.length,
  );
  // One that shares fewer of the person's words than another is not meant:
  // “planning meeting” is not every other meeting.
  const saidOfTitle = ({ reference: { title } }: ReadAppointment) =>
    [...wordsIn(title)].filter((word) => said.has(word));
  const shared = found.map(saidOfTitle);
  found = found.filter((item) => {
    const own = saidOfTitle(item);
    return !shared.some(
      (other) =>
        own.length > 0 &&
        other.length > own.length &&
        own.every((word) => other.includes(word)),
    );
  });
  const moves = draft.kind === 'move_appointment';
  if (draft.day !== null && saysDay(request))
    found = found.filter((item) => on(item).date === draft.day);
  // In a move, a day of the week may be the new one.
  const days = moves ? [] : weekdaysSaid(asking[0] ?? '');
  if (days.length)
    found = found.filter((item) => days.includes(on(item).weekday));
  if (found.length > 1 && named.length === 1) {
    const atHour = found.filter((item) => {
      const { time } = on(item);
      return saysHour(request, time) && !(moves && draft.time === time);
    });
    if (atHour.length === 1 && atHour[0] === named[0]) return atHour;
  }
  return found;
}

type Found = NonNullable<AskAction['found']>;

const extraWords = {
  series: 'This is for one appointment only.',
  people: 'I can’t invite people or write to them.',
  other: 'I can do one thing at a time, so ask me the rest on its own.',
} as const;

export function changedAppointment(
  draft: ChangeDraft,
  appointments: readonly ReadAppointment[],
  context: AskActionContext,
): Understood {
  const { kind } = draft;
  const { timeZone } = context;
  const skill = askActions[kind];
  const request = context.asking.join('\n');
  const extras = new Set(draft.extras);
  if (
    saysRepeats(request) ||
    /\b(?:series|all of (?:them|these|those))\b/i.test(request)
  )
    extras.add('series');
  const cannot = [...extras].map((extra) => extraWords[extra]);
  const rest =
    extras.has('series') || extras.has('people')
      ? [...cannot, `For more than that, use ${skill.page}.`].join(' ')
      : cannot.join(' ');
  const say = (
    texts: string[],
    found: Found = [],
    about: AskReference[] = [],
    action: AskAction | null = { kind, appointment: null, found },
  ): Understood => ({
    texts: [texts.join(' '), ...(rest ? [rest] : [])],
    action,
    about,
  });

  const open = meant(draft, appointments, context);
  if (!open.length) {
    const closed = appointments.find(
      ({ key, reference }) =>
        draft.records.includes(key) && !reference.actions?.length,
    );
    return closed
      ? say([
          `“${closed.reference.title}” on ${momentWords(new Date(startsAtOf(closed)), timeZone)} is over or already cancelled, so nothing has changed.`,
        ])
      : say([
          'I could not find that appointment in what I read of your calendar, so nothing has changed.',
          skill.ask.records,
        ]);
  }

  // Moving and cancelling are the organizer's; replying is an invitee's.
  const own = open.filter(({ reference }) => reference.actions?.includes(kind));
  if (own.length && own.length < open.length)
    // Both kinds fit, so each is shown with what the person can do with it.
    return say(
      [`I found ${open.length} appointments that fit.`, skill.ask.day],
      [],
      open.slice(0, mostChoices).map(({ reference }) => reference),
    );
  if (!own.length) {
    const several = open.length > 1;
    const title = open[0]?.reference.title ?? '';
    return say(
      [
        kind === 'reply_to_invitation'
          ? several
            ? 'You made these appointments, so there is no invitation to answer. You can move or cancel them.'
            : `You made “${title}”, so there is no invitation to answer. You can move or cancel it.`
          : several
            ? 'Someone else made these appointments, so only they can move or cancel them. You can answer the invitations.'
            : `Someone else made “${title}”, so only they can move or cancel it. You can answer the invitation.`,
      ],
      [],
      open.slice(0, mostChoices).map(({ reference }) => reference),
      null,
    );
  }

  const offer = (
    item: ReadAppointment,
    change: Partial<Found[number]> = {},
  ) => ({
    eventId: item.reference.id ?? '',
    title: item.reference.title,
    startsAt: startsAtOf(item),
    endsAt: item.endsAt,
    timeZone,
    to: null,
    response: draft.kind === 'reply_to_invitation' ? draft.response : null,
    ...change,
  });
  const newTime = (item: ReadAppointment) =>
    draft.kind === 'move_appointment'
      ? movedTo(draft, item, context)
      : undefined;

  const [only] = own;
  if (own.length > 1 || !only) {
    const shown = own.slice(0, mostChoices);
    return say(
      [
        `I found ${own.length} appointments that fit.`,
        ...(shown.length < own.length
          ? [
              `Here are the first ${shown.length}; the others are in ${skill.page}.`,
            ]
          : []),
        skill.ask.day,
      ],
      shown.map((item) => offer(item, { to: newTime(item)?.to ?? null })),
      shown.map(({ reference }) => reference),
    );
  }

  // The model alone matched it, for example “my teeth” with “Dentist”.
  const check =
    !saysDay(request) &&
    ![...wordsIn(only.reference.title)].some((word) =>
      wordsIn(request).has(word),
    )
      ? ['Check that this is the one you mean.']
      : [];
  const which = `“${only.reference.title}” on ${momentWords(new Date(startsAtOf(only)), timeZone)}`;
  const moved = newTime(only);
  if (moved)
    return moved.to
      ? say(
          [
            `I can move ${which} to ${momentWords(new Date(moved.to.startsAt), timeZone)}.`,
            ...moved.notes,
            ...check,
          ],
          [offer(only, { to: moved.to })],
          [only.reference],
        )
      : say(
          [`I can’t move ${which} yet.`, ...moved.notes],
          [offer(only)],
          [only.reference],
        );
  if (draft.kind === 'reply_to_invitation')
    return say(
      draft.response === null
        ? [
            `You are invited to ${which}.`,
            askActions.reply_to_invitation.ask.response,
          ]
        : [
            `I can answer the invitation to ${which} with “${replies[draft.response]}”.`,
            ...check,
          ],
      [offer(only)],
      [only.reference],
    );
  return say(
    [`I can cancel ${which}.`, ...check],
    [offer(only)],
    [only.reference],
  );
}

const replies = {
  accepted: 'Accept',
  tentative: 'Maybe',
  declined: 'Decline',
} as const;

/** The new time of a move, or what to ask. What was not said stays as it is. */
function movedTo(
  draft: AskDraft<'move_appointment'>,
  item: ReadAppointment,
  context: AskActionContext,
): { to: { startsAt: string; endsAt: string } | null; notes: string[] } {
  const { ask, defaults } = askActions.move_appointment;
  const from = onClock(startsAtOf(item), context.timeZone);
  const { date, time } = saidOf(draft, context);
  if (!date && !time) return { to: null, notes: [ask.dateAndTime] };
  const start = startOf(
    date ?? from.date,
    time ?? from.time,
    context,
    ask,
    from.weekday,
  );
  if ('questions' in start) return { to: null, notes: start.questions };
  const length =
    draft.minutes === null
      ? Date.parse(item.endsAt) - Date.parse(startsAtOf(item))
      : draft.minutes * 60_000;
  const to = {
    startsAt: start.startsAt.toISOString(),
    endsAt: new Date(start.startsAt.getTime() + length).toISOString(),
  };
  if (
    Date.parse(to.startsAt) === Date.parse(startsAtOf(item)) &&
    Date.parse(to.endsAt) === Date.parse(item.endsAt)
  )
    return {
      to: null,
      notes: ['It is already at that time.', ask.dateAndTime],
    };
  return {
    to,
    notes: [
      ...(date ? [] : [defaults.date.words]),
      ...(time ? [] : [defaults.time.words]),
    ],
  };
}
