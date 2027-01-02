import assert from 'node:assert/strict';
import test from 'node:test';
import { dayStart, mayConcernOthers } from '../src/ask-sources.js';
import { askLookups, askSources } from '../src/modules/assistant/ask-skills.js';
import {
  AskOutputError,
  fitReadings,
  prepareAnswer,
  prepareUnderstanding,
  unsupportedFigures,
  type AskSentReading,
} from '../src/modules/assistant/ask-task.js';
import { dayIn } from '../src/modules/assistant/service.js';
import { workItemKinds } from '../src/modules/workspaces/contracts.js';

const question = {
  turnId: '00000000-0000-4000-8000-000000000001',
  question: 'What is due this week?',
  earlier: [{ question: 'Hello', answer: 'Hello. What would you like?' }],
  today: '2026-12-31',
  timeZone: 'America/New_York',
  todayLabel: 'Thursday, December 31, 2026',
};
const reading: AskSentReading = {
  source: 'work',
  state: 'read',
  facts: { Overdue: '2' },
  found: 1,
  partial: false,
  records: [
    {
      key: 'r1',
      what: 'Assignment to hand in',
      title: 'Essay',
      details: { due: 'Monday, January 4, 2027 at 9:00 AM', count: '1,250' },
    },
  ],
};
const refuses = (run: () => unknown, reason: string) =>
  assert.throws(
    run,
    (error: unknown) =>
      error instanceof AskOutputError && error.reason === reason,
    reason,
  );

void test('a question becomes lookups, and nothing else is accepted', () => {
  const task = prepareUnderstanding(question);
  assert.ok(!task.request.input.includes(question.turnId));
  const plan = (read: unknown, change: object = {}) =>
    task.validate(
      JSON.stringify({
        schema: 'ask-plan/v1',
        taskDigest: task.taskDigest,
        read,
        ...change,
      }),
    );
  const week = { source: 'calendar', from: '2026-12-31', to: '2027-01-06' };
  assert.deepEqual(plan([{ source: 'work' }, week, { source: 'work' }]), {
    read: [{ source: 'work' }, week],
    skill: null,
  });
  assert.deepEqual(plan([], { skill: 'add_appointment' }), {
    read: [],
    skill: 'add_appointment',
  });
  refuses(() => plan([], { skill: 'send_message' }), 'wrong_shape');
  refuses(() => plan([{ source: 'health' }]), 'wrong_shape');
  refuses(() => plan([{ source: 'records', text: 'x' }]), 'wrong_shape');
  refuses(() => plan([{ ...week, to: '2027-06-01' }]), 'wrong_dates');
  refuses(() => plan([{ ...week, to: '2026-12-01' }]), 'wrong_dates');
  refuses(() => plan([], { taskDigest: 'a'.repeat(64) }), 'other_task');
  refuses(() => task.validate('Sure! Here it is'), 'not_json');
});

void test('an answer names only records that were read and figures they give', () => {
  const task = prepareAnswer(question, [reading]);
  const answer = (text: string, records: string[] = []) =>
    task.validate(
      '```json\n' +
        JSON.stringify({
          schema: 'ask-answer/v1',
          taskDigest: task.taskDigest,
          blocks: [{ kind: 'paragraph', text, records }],
        }) +
        '\n```',
    ).blocks[0];
  assert.deepEqual(
    answer('Your **Essay** (r1) is due January 4 at 9 AM; 2 are overdue.', [
      'r1',
      'r1',
    ]),
    {
      kind: 'paragraph',
      text: 'Your Essay is due January 4 at 9 AM; 2 are overdue.',
      records: ['r1'],
    },
  );
  refuses(() => answer('Your essay is due.', ['r2']), 'unknown_record');
  refuses(() => answer('You have 7 essays.'), 'unsupported_figure');
  refuses(() => answer('See https://example.test now.'), 'web_address');
  // A record's own key supports no figure.
  assert.deepEqual(unsupportedFigures('1250 and 3', 'the 1,250 words'), ['3']);
});

void test('a refused lookup is told as refused, with nothing from it', () => {
  const { request } = prepareAnswer(question, [
    {
      source: 'records',
      state: 'refused',
      facts: {},
      found: 0,
      partial: false,
      records: [],
    },
  ]);
  const sent = JSON.parse(request.input) as { read: unknown[] };
  assert.deepEqual(sent.read, [{ source: 'records', state: 'refused' }]);
});

void test('a long list never hides the others and says that there is more', () => {
  const many = Array.from({ length: 400 }, (_, index) => ({
    key: `r${index + 1}`,
    what: 'Work to grade',
    title: 'T'.repeat(400),
    details: {},
  }));
  const [long, short] = fitReadings([
    { ...reading, records: many },
    { ...reading, records: [{ ...many[0]!, key: 'r401' }] },
  ]);
  assert.ok(long && long.records.length < 400 && long.partial);
  assert.ok(short && short.records.length === 1 && !short.partial);
  assert.ok(prepareAnswer(question, [long, short]).request.input.length > 0);
});

void test('only named kinds are read; health, custody and support are not', () => {
  assert.deepEqual(
    workItemKinds.filter((kind) => !(kind in askLookups.work.send.kinds)),
    [
      'absence-calls',
      'absence-notices',
      'excuses',
      'guardians',
      'class-check-ins',
      'deferrals',
      'attendance-letters',
      'message-reports',
      'care-requests',
      'qualifications',
      'guardian-requests',
    ],
  );
  assert.ok(!('supervision' in askLookups.calendar.send.kinds));
});

void test('the list of skills cannot loosen what is kept back about children', () => {
  const others = askSources.flatMap((source) =>
    Object.keys(askLookups[source].send.kinds).filter((kind) =>
      mayConcernOthers(source, kind),
    ),
  );
  assert.deepEqual(others, [
    'grade-reviews',
    'session-attendance',
    'record-corrections',
    'attendance-gaps',
    'learning-hours',
    'age-exceptions',
    'conference',
    'family',
    'conversation',
    'invoice',
  ]);
  // A kind that is new to the list is kept back until the code says otherwise.
  for (const source of askSources)
    assert.ok(mayConcernOthers(source, 'something-new'));
});

void test('days start where the person is, also when the clocks change', () => {
  for (const [day, zone, start] of [
    ['2026-12-31', 'America/New_York', '2026-12-31T05:00:00.000Z'],
    ['2026-03-29', 'Europe/Paris', '2026-03-28T23:00:00.000Z'],
    ['2026-03-30', 'Europe/Paris', '2026-03-29T22:00:00.000Z'],
    ['2026-07-01', 'Asia/Kolkata', '2026-06-30T18:30:00.000Z'],
  ] as const)
    assert.equal(dayStart(day, zone).toISOString(), start, `${day} ${zone}`);
  assert.deepEqual(
    dayIn('Pacific/Auckland', new Date('2026-12-31T12:00:00Z')),
    { today: '2027-01-01', todayLabel: 'Friday, January 1, 2027' },
  );
});
