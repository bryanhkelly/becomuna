import { askActions, type AskDraftAction } from './ask-skills.js';
import type { AskAction } from './contracts.js';

/**
 * What a proposal means. The model only proposes, in the exact shape its entry
 * in `ask-skills.ts` gives; the rules here decide, and the person's own button
 * does it through the command their pages already use.
 */
const { add_appointment: adding } = askActions;
type Extra = AskDraftAction['extras'][number];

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
const saysDay = (words: string) =>
  dayWords.test(words) || weekdays.some(([, name]) => name.test(words));

/** Whether the person's words hold this hour, so that a guess is not taken. */
function saysHour(words: string, time: string): boolean {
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

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? '' : 's'}`;
const lengthWords = (minutes: number) =>
  [
    minutes >= 60 && plural(Math.floor(minutes / 60), 'hour'),
    minutes % 60 && plural(minutes % 60, 'minute'),
  ]
    .filter(Boolean)
    .join(' and ');

const extraWords: Record<Extra, string> = {
  people: 'I can’t invite people yet, so nobody is invited.',
  repeats: 'I can’t repeat an appointment yet, so this is for one time only.',
  related:
    'I can’t link an appointment to a class, program or organization yet.',
  change: 'I can’t change or cancel an appointment yet.',
  other:
    'I can set only the title, day, time and length, one appointment at a time. I left out the rest of what you asked.',
};

export interface AskActionContext {
  /** The question, and the ones it completes, latest first. */
  asking: readonly string[];
  /** Everything the person wrote in the conversation so far. */
  written: readonly string[];
  today: string;
  timeZone: string;
  now: Date;
  /** The same for the same question, so that it is added once. */
  eventId: string;
}

/**
 * What Becomuna makes of a proposal: an appointment the person may add, or
 * what it still needs to know. All words and moments are ours.
 */
export function understoodAction(
  draft: AskDraftAction,
  context: AskActionContext,
): { texts: string[]; action: AskAction } {
  const { asking, written, today, timeZone, now, eventId } = context;
  const title = draft.title.trim();
  const words = written.join('\n');
  const { date: day } = draft;
  const date = day !== null && saysDay(words) ? day : null;
  const time =
    draft.time !== null && saysHour(words, draft.time) ? draft.time : null;
  const dayWordsOf = (value: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(
      new Date(`${value}T00:00:00Z`),
    );

  const request = asking.join('\n');
  const extras = new Set<Extra>(draft.extras);
  if (/\b(?:invit(?:e|es|ing)|with)\b/i.test(request)) extras.add('people');
  if (
    /\b(?:every|each|daily|weekly|biweekly|monthly|yearly|recurring|repeat(?:s|ing)?)\b/i.test(
      request,
    )
  )
    extras.add('repeats');
  const cannot = [...extras].map((extra) => extraWords[extra]);

  const needs = (...texts: string[]) => ({
    texts: [
      [`I can’t add “${title}” yet.`, ...texts].join(' '),
      ...(cannot.length
        ? [[...cannot, `You can do that yourself in ${adding.page}.`].join(' ')]
        : []),
    ],
    action: { kind: draft.kind, appointment: null },
  });

  if (!date) return needs(time ? adding.ask.date : adding.ask.dateAndTime);
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const named = weekdays.flatMap(([, name], index) =>
    name.test(asking[0] ?? '') ? [index] : [],
  );
  const full = { dateStyle: 'full' } as const;
  if (named.length && !named.includes(weekday)) {
    const other = weekdays[named[0] ?? 0]?.[0] ?? '';
    return needs(
      `${dayWordsOf(date, { dateStyle: 'long' })} is a ${dayWordsOf(date, { weekday: 'long' })}, not a ${other.charAt(0).toUpperCase()}${other.slice(1)}. Which day do you mean?`,
      ...(time ? [] : [adding.ask.time]),
    );
  }
  if (date < today)
    return needs(
      `${dayWordsOf(date, full)} has already passed. What day and time should it be?`,
    );
  if (!time) return needs(adding.ask.time);
  const moments = momentsAt(date, time, timeZone);
  const [startsAt] = moments;
  const clock = (at: Date, zone = timeZone) =>
    new Intl.DateTimeFormat('en-US', { timeZone: zone, timeStyle: 'short' })
      .format(at)
      .replace(/\s/g, ' ');
  const timeSaid = clock(new Date(`${date}T${time}:00Z`), 'UTC');
  if (!startsAt || moments.length > 1)
    return needs(
      `Clocks change on ${dayWordsOf(date, full)}, so ${timeSaid} ${startsAt ? 'comes twice' : 'does not exist'} that day. What other time should it start?`,
    );
  if (startsAt <= now)
    return needs(
      `${dayWordsOf(date, full)} at ${timeSaid} has already passed. What day and time should it be?`,
    );

  const usual = adding.defaults.minutes;
  const minutes = draft.minutes ?? usual.value;
  return {
    texts: [
      [
        `I can add “${title}” on ${dayWordsOf(date, full)} at ${timeSaid} for ${lengthWords(minutes)}.`,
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
