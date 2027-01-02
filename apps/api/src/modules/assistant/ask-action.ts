import { askActions, type AskDraft } from './ask-skills.js';
import type { AskAction } from './contracts.js';

/**
 * What a proposal means. The model only proposes, in the exact shape its entry
 * in `ask-skills.ts` gives; the rules here decide, and the person's own button
 * does it through the command their pages already use.
 */
const { add_appointment: adding } = askActions;
type Draft = AskDraft<'add_appointment'>;
type Extra = Draft['extras'][number];

const weekdays = [
  ['sunday', /\bsundays?\b/i],
  ['monday', /\b(?:monday|mon)s?\b/i],
  ['tuesday', /\b(?:tuesday|tues|tue)s?\b/i],
  ['wednesday', /\b(?:wednesday|wed)s?\b/i],
  ['thursday', /\b(?:thursday|thurs|thur|thu)s?\b/i],
  ['friday', /\b(?:friday|fri)s?\b/i],
  ['saturday', /\bsaturdays?\b/i],
] as const;
const dayWords =
  /\b(?:today|tonight|tomorrow|tmrw?|days?|weeks?|weekend|months?|jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec|(?:janu|febru)ary|march|april|june|july|august|(?:septem|octo|novem|decem)ber)\b|\d(?:st|nd|rd|th)\b|\d[/-]\d/i;
const hourWords =
  'midnight one two three four five six seven eight nine ten eleven twelve'.split(
    ' ',
  );

/** Whether the person named a day at all. */
export const saysDay = (words: string) =>
  dayWords.test(words) || weekdays.some(([, name]) => name.test(words));

/** Whether the person's words hold this hour, so that a guess is not taken. */
export function saysHour(words: string, time: string): boolean {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  const said = new Set(
    [...words.matchAll(/\d+/g)].map(([digits]) =>
      // "0930" and "930" are written without a colon.
      digits.length > 2 ? Math.floor(Number(digits) / 100) : Number(digits),
    ),
  );
  for (const [index, word] of hourWords.entries())
    if (new RegExp(`\\b${word}\\b`, 'i').test(words)) said.add(index);
  if (/\b(?:noon|midday)\b/i.test(words)) said.add(12);
  // "Quarter to ten" is 9:45.
  const hours = minute < 30 ? [hour] : [hour, (hour + 1) % 24];
  return hours.some((item) => said.has(item) || said.has(item % 12 || 12));
}

/** How a zone's clock reads at a moment, as if it were UTC. */
function clockReading(at: number, timeZone: string): number {
  const part = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
      .formatToParts(at)
      .map(({ type, value }) => [type, Number(value)]),
  );
  return Date.UTC(
    part['year'] ?? 0,
    (part['month'] ?? 1) - 1,
    part['day'],
    part['hour'],
    part['minute'],
    part['second'],
  );
}

/**
 * Every moment a zone's clock shows this day and time: one, except that there
 * is none where clocks go forward and two where they go back.
 */
export function momentsAt(date: string, time: string, timeZone: string) {
  const wanted = Date.parse(`${date}T${time}:00Z`);
  const around = [wanted - 86_400_000, wanted + 86_400_000];
  const guesses = around.map(
    (at) => wanted - (clockReading(at, timeZone) - at),
  );
  return [...new Set(guesses)]
    .filter((at) => clockReading(at, timeZone) === wanted)
    .map((at) => new Date(at));
}

/** The days of the week the words name, Sunday as 0. */
export const weekdaysSaid = (words: string) =>
  weekdays.flatMap(([, name], index) => (name.test(words) ? [index] : []));
const weekdayNames = weekdays.map(
  ([name]) => `${name.charAt(0).toUpperCase()}${name.slice(1)}`,
);

const full = { dateStyle: 'full' } as const;
/** A calendar day in words. */
const dayWordsOf = (
  value: string,
  options: Intl.DateTimeFormatOptions = full,
) =>
  new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(
    new Date(`${value}T00:00:00Z`),
  );
const clockOf = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, timeStyle: 'short' })
    .format(at)
    .replace(/\s/g, ' ');

/** A moment as a person says it: a day at a time, on their own clock. */
export const momentWords = (at: Date, timeZone: string) =>
  `${new Intl.DateTimeFormat('en-US', { ...full, timeZone }).format(at)} at ${clockOf(at, timeZone)}`;

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? '' : 's'}`;
const lengthWords = (minutes: number) =>
  [
    minutes >= 60 && plural(Math.floor(minutes / 60), 'hour'),
    minutes % 60 && plural(minutes % 60, 'minute'),
  ]
    .filter(Boolean)
    .join(' and ');

export interface AskActionContext {
  /** The question, and the ones it completes, latest first. */
  asking: readonly string[];
  /** Everything the person wrote in the conversation so far. */
  written: readonly string[];
  today: string;
  timeZone: string;
  now: Date;
}

/** The day and time the model gave, as far as the person said them. */
export function saidOf(
  { date, time }: { date: string | null; time: string | null },
  { written }: AskActionContext,
) {
  const words = written.join('\n');
  return {
    date: date !== null && saysDay(words) ? date : null,
    time: time !== null && saysHour(words, time) ? time : null,
  };
}

/**
 * The moment a day and time mean, or what to ask when they do not mean one
 * moment that is still ahead.
 */
export function startOf(
  date: string,
  time: string | null,
  { asking, today, timeZone, now }: AskActionContext,
  ask: { time: string; dateAndTime: string },
  /** A day of the week named for another reason, such as the day it is on. */
  otherDay?: number,
): { startsAt: Date } | { questions: string[] } {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const named = weekdaysSaid(asking[0] ?? '').filter((day) => day !== otherDay);
  const [other] = named;
  if (other !== undefined && !named.includes(weekday) && weekday !== otherDay)
    return {
      questions: [
        `${dayWordsOf(date, { dateStyle: 'long' })} is a ${weekdayNames[weekday]}, not a ${weekdayNames[other]}. Which day do you mean?`,
        ...(time ? [] : [ask.time]),
      ],
    };
  const passed = (when: string) => ({
    questions: [`${when} has already passed. ${ask.dateAndTime}`],
  });
  if (date < today) return passed(dayWordsOf(date));
  if (!time) return { questions: [ask.time] };
  const moments = momentsAt(date, time, timeZone);
  const [startsAt] = moments;
  const timeSaid = clockOf(new Date(`${date}T${time}:00Z`), 'UTC');
  if (!startsAt || moments.length > 1)
    return {
      questions: [
        `Clocks change on ${dayWordsOf(date)}, so ${timeSaid} ${startsAt ? 'comes twice' : 'does not exist'} that day. What other time should it start?`,
      ],
    };
  return startsAt <= now
    ? passed(`${dayWordsOf(date)} at ${timeSaid}`)
    : { startsAt };
}

/** Words for doing something again and again. */
export const saysRepeats = (words: string) =>
  /\b(?:every|each|daily|weekly|biweekly|monthly|yearly|recurring|repeat(?:s|ing)?)\b/i.test(
    words,
  );

const extraWords: Record<Extra, string> = {
  people: 'I can’t invite people yet, so nobody is invited.',
  repeats: 'I can’t repeat an appointment yet, so this is for one time only.',
  related:
    'I can’t link an appointment to a class, program or organization yet.',
  change:
    'I can do one thing at a time, so ask me on its own to move or cancel an appointment.',
  other:
    'I can set only the title, day, time and length, one appointment at a time. I left out the rest of what you asked.',
};

/**
 * What Becomuna makes of a new appointment: one the person may add, or what it
 * still needs to know. All words and moments are ours.
 */
export function newAppointment(
  draft: Draft,
  context: AskActionContext,
  /** The same for the same question, so that it is added once. */
  eventId: string,
): { texts: string[]; action: AskAction } {
  const title = draft.title.trim();
  const request = context.asking.join('\n');
  const extras = new Set<Extra>(draft.extras);
  if (/\b(?:invit(?:e|es|ing)|with)\b/i.test(request)) extras.add('people');
  if (saysRepeats(request)) extras.add('repeats');
  const cannot = [...extras].map((extra) => extraWords[extra]);

  const needs = (questions: string[]) => ({
    texts: [
      [`I can’t add “${title}” yet.`, ...questions].join(' '),
      ...(cannot.length
        ? [[...cannot, `You can do that yourself in ${adding.page}.`].join(' ')]
        : []),
    ],
    action: { kind: draft.kind, appointment: null },
  });

  const { date, time } = saidOf(draft, context);
  if (!date) return needs([time ? adding.ask.date : adding.ask.dateAndTime]);
  const start = startOf(date, time, context, {
    time: adding.ask.time,
    dateAndTime: 'What day and time should it be?',
  });
  if ('questions' in start) return needs(start.questions);

  const { startsAt } = start;
  const { timeZone } = context;
  const usual = adding.defaults.minutes;
  const minutes = draft.minutes ?? usual.value;
  return {
    texts: [
      [
        `I can add “${title}” on ${momentWords(startsAt, timeZone)} for ${lengthWords(minutes)}.`,
        ...(draft.minutes === null ? [usual.words] : []),
        adding.confirm,
      ].join(' '),
      ...(cannot.length
        ? [
            [
              ...cannot,
              `You can do that yourself in ${adding.page}, or with Change details.`,
            ].join(' '),
          ]
        : []),
    ],
    action: {
      kind: draft.kind,
      appointment: {
        eventId,
        title,
        startsAt: startsAt.toISOString(),
        endsAt: new Date(startsAt.getTime() + minutes * 60_000).toISOString(),
        timeZone,
      },
    },
  };
}
