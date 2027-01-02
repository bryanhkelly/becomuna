import assert from 'node:assert/strict';
import test from 'node:test';
import {
  momentsAt,
  newAppointment,
} from '../src/modules/assistant/ask-action.js';
import type { AskDraft } from '../src/modules/assistant/ask-skills.js';
import {
  AskOutputError,
  prepareAnswer,
} from '../src/modules/assistant/ask-task.js';

type Draft = AskDraft<'add_appointment'>;
const eventId = '00000000-0000-4000-8000-000000000009';
const draft = (change: Partial<Draft> = {}): Draft => ({
  kind: 'add_appointment',
  title: 'Private meeting',
  date: '2027-01-11',
  time: '09:00',
  minutes: 60,
  extras: [],
  ...change,
});
/** What Becomuna makes of a proposal on Saturday, January 2, 2027 at 7 AM. */
function understood(
  question: string,
  change: Partial<Draft> = {},
  timeZone = 'America/New_York',
  earlier: string[] = [],
) {
  const { texts, action } = newAppointment(
    draft(change),
    {
      asking: [question, ...earlier],
      written: [question, ...earlier],
      today: '2027-01-02',
      timeZone,
      now: new Date('2027-01-02T12:00:00Z'),
    },
    eventId,
  );
  return { text: texts.join('\n'), appointment: action.appointment };
}
const asks = (words: RegExp, ...input: Parameters<typeof understood>) => {
  const { text, appointment } = understood(...input);
  assert.match(text, words);
  assert.equal(appointment, null, text);
};
const plain = 'schedule a private meeting on monday jan 11th at 9am for 1 hour';

void test('a whole request becomes one appointment at the person’s own time', () => {
  const { text, appointment } = understood(plain);
  assert.deepEqual(appointment, {
    eventId,
    title: 'Private meeting',
    startsAt: '2027-01-11T14:00:00.000Z',
    endsAt: '2027-01-11T15:00:00.000Z',
    timeZone: 'America/New_York',
  });
  assert.equal(
    text,
    'I can add “Private meeting” on Monday, January 11, 2027 at 9:00 AM for 1 hour. It goes on your calendar only when you press Add appointment.',
  );
  assert.equal(
    understood(plain, {}, 'Asia/Kolkata').appointment?.startsAt,
    '2027-01-11T03:30:00.000Z',
  );
});

void test('a length that was not said is 1 hour, and the person is told', () => {
  const { text, appointment } = understood('meeting Jan 11 at 9am', {
    minutes: null,
  });
  assert.match(text, /You did not say how long, so I chose 1 hour\./);
  assert.equal(appointment?.endsAt, '2027-01-11T15:00:00.000Z');
  assert.match(
    understood('Jan 11, quarter to ten, 90 minutes', {
      time: '09:45',
      minutes: 90,
    }).text,
    /at 9:45 AM for 1 hour and 30 minutes/,
  );
});

void test('a missing day or time is asked for, also when the model guessed', () => {
  asks(/What day and time should it be\?/, 'schedule a meeting', {
    date: null,
    time: null,
  });
  asks(/What time should it start\?/, 'a meeting on Monday', { time: null });
  asks(/What day should it be\?/, 'a meeting at 9am', { date: null });
  asks(/What time should it start\?/, 'a meeting on Monday');
  asks(/What day should it be\?/, 'a meeting at 9am');
  // An earlier question may hold the rest.
  assert.ok(
    understood('at 9am', {}, 'UTC', ['a meeting on Monday']).appointment,
  );
});

void test('a weekday and a date that disagree are asked about', () => {
  asks(
    /January 11, 2027 is a Monday, not a Tuesday\. Which day do you mean\?/,
    'a meeting on Tuesday Jan 11 at 9am',
  );
});

void test('a time that has passed is said to have passed', () => {
  asks(/Friday, January 1, 2027 has already passed/, 'Jan 1 at 9am', {
    date: '2027-01-01',
  });
  // 7 AM today has just come.
  asks(/at 7:00 AM has already passed/, 'today at 7am', {
    date: '2027-01-02',
    time: '07:00',
  });
});

void test('what Ask cannot do is never left out silently', () => {
  const invited = understood('Meet Jan 11 at 9am and invite Ana', {
    extras: ['people'],
  });
  assert.match(invited.text, /nobody is invited/);
  assert.match(invited.text, /Calendar/);
  assert.ok(invited.appointment);
  // Also when the model left it out.
  const { text } = understood('Meet with Ana every week from Jan 11 at 9am');
  assert.match(text, /nobody is invited/);
  assert.match(text, /one time only/);
  // And while a day is still missing, or was asked for just before.
  asks(/nobody is invited/, 'Invite Ana at 9am', { date: null });
  assert.match(
    understood('Monday at 9am', {}, 'UTC', ['Meet with Ana']).text,
    /nobody is invited/,
  );
});

void test('a time that clocks skip or show twice is asked about', () => {
  const night = (date: string, time: string) =>
    [`on ${date} at 1:30 or 2:30 am`, { date, time }] as const;
  asks(/2:30 AM does not exist that day/, ...night('2027-03-14', '02:30'));
  asks(/1:30 AM comes twice that day/, ...night('2027-11-07', '01:30'));
  // The rest of that day is on its own clock.
  assert.deepEqual(
    [
      ['2027-03-14', '01:30'],
      ['2027-03-14', '09:00'],
      ['2027-11-07', '09:00'],
    ].map(([date = '', time = '']) =>
      momentsAt(date, time, 'America/New_York').map((at) => at.toISOString()),
    ),
    [
      ['2027-03-14T06:30:00.000Z'],
      ['2027-03-14T13:00:00.000Z'],
      ['2027-11-07T14:00:00.000Z'],
    ],
  );
});

void test('only a proposal in the exact shape is accepted', () => {
  const task = prepareAnswer(
    {
      turnId: eventId,
      question: plain,
      earlier: [],
      today: '2027-01-02',
      todayLabel: 'Saturday, January 2, 2027',
      timeZone: 'America/New_York',
    },
    [],
    'add_appointment',
  );
  const given = (action: unknown, blocks: unknown[] = []) =>
    task.validate(
      JSON.stringify({
        schema: 'ask-answer/v1',
        taskDigest: task.taskDigest,
        blocks,
        action,
      }),
    );
  assert.deepEqual(given(draft()).action, draft());
  const words = { kind: 'paragraph', text: 'Hello.', records: [] };
  assert.equal(given(null, [words]).action, null);
  const refuses = (run: () => unknown, reason: string) =>
    assert.throws(
      run,
      (error: unknown) =>
        error instanceof AskOutputError && error.reason === reason,
      reason,
    );
  for (const change of [
    { kind: 'cancel_appointment' },
    { title: ' ' },
    { title: 'x'.repeat(201) },
    { date: '2027-02-30' },
    { date: 'Monday' },
    { time: '9am' },
    { time: '24:00' },
    { minutes: 0 },
    { minutes: 2000 },
    { extras: ['video'] },
    { startsAt: '2027-01-11T14:00:00Z' },
    { eventId },
  ])
    refuses(() => given({ ...draft(), ...change }), 'wrong_shape');
  refuses(() => given(null), 'empty_part');
  refuses(() => given(draft({ title: 'Meeting 77' })), 'unsupported_figure');
  refuses(() => given(draft({ title: 'www.example.test' })), 'web_address');
});
