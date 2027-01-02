import assert from 'node:assert/strict';
import test from 'node:test';
import {
  changedAppointment,
  type ChangeDraft,
  type ReadAppointment,
} from '../src/modules/assistant/ask-appointment.js';
import {
  actionsFor,
  type AskDraft,
} from '../src/modules/assistant/ask-skills.js';
import {
  isIncomplete,
  wholeAnswer,
  type AskAnswer,
} from '../src/modules/assistant/contracts.js';

/** One hour long, in New York, where January is five hours behind UTC. */
const at = (
  key: string,
  title: string,
  startsAt: string,
  role: 'organizer' | 'invitee' | 'nobody' = 'organizer',
): ReadAppointment => ({
  key,
  endsAt: new Date(Date.parse(startsAt) + 3_600_000).toISOString(),
  reference: {
    source: 'calendar',
    kind: 'personal',
    id: `event-${key}`,
    title,
    state: 'scheduled',
    role: null,
    startsAt,
    sourceId: null,
    participantId: null,
    personId: null,
    organizationId: null,
    operationId: null,
    classId: null,
    deploymentId: null,
    siteId: null,
    launchId: null,
    actions: actionsFor('calendar', 'personal', role),
  },
});
const dentist = at('r1', 'Dentist', '2027-01-05T15:00:00.000Z'); // Tuesday 10
const later = at('r2', 'Dentist', '2027-01-07T19:00:00.000Z'); // Thursday 2 PM
const budget = at('r3', 'Budget meeting', '2027-01-08T14:00:00.000Z'); // Fri 9
const planning = at(
  'r4',
  'Planning meeting',
  '2027-01-08T20:00:00.000Z',
  'invitee',
);

const move = (
  change: Partial<AskDraft<'move_appointment'>> = {},
): ChangeDraft => ({
  kind: 'move_appointment',
  records: ['r1'],
  day: null,
  date: null,
  time: null,
  minutes: null,
  extras: [],
  ...change,
});
const cancel = (
  change: Partial<AskDraft<'cancel_appointment'>> = {},
): ChangeDraft => ({
  kind: 'cancel_appointment',
  records: ['r1'],
  day: null,
  extras: [],
  ...change,
});
const reply = (
  change: Partial<AskDraft<'reply_to_invitation'>> = {},
): ChangeDraft => ({
  kind: 'reply_to_invitation',
  records: ['r4'],
  day: null,
  response: null,
  extras: [],
  ...change,
});

/** What Becomuna makes of it on Saturday, January 2, 2027 at 7 AM. */
function understood(
  question: string,
  draft: ChangeDraft,
  appointments = [dentist, budget, planning],
  earlier: string[] = [],
) {
  const { texts, action, about } = changedAppointment(draft, appointments, {
    asking: [question, ...earlier],
    written: [question, ...earlier],
    today: '2027-01-02',
    timeZone: 'America/New_York',
    now: new Date('2027-01-02T12:00:00Z'),
  });
  return {
    text: texts.join('\n'),
    action,
    found: action?.found ?? [],
    about: about.map(({ id }) => id),
  };
}

void test('a move keeps what was not said and names both times', () => {
  const { text, found } = understood(
    'Move my dentist appointment to Thursday at 3pm',
    move({ date: '2027-01-07', time: '15:00' }),
  );
  assert.equal(
    text,
    'I can move “Dentist” on Tuesday, January 5, 2027 at 10:00 AM to Thursday, January 7, 2027 at 3:00 PM.',
  );
  assert.deepEqual(found, [
    {
      eventId: 'event-r1',
      title: 'Dentist',
      startsAt: '2027-01-05T15:00:00.000Z',
      endsAt: '2027-01-05T16:00:00.000Z',
      timeZone: 'America/New_York',
      to: {
        startsAt: '2027-01-07T20:00:00.000Z',
        endsAt: '2027-01-07T21:00:00.000Z',
      },
      response: null,
    },
  ]);
  const sameTime = understood(
    'Move the dentist to Thursday',
    move({ date: '2027-01-07' }),
  );
  assert.match(sameTime.text, /so the time stays the same/);
  assert.equal(sameTime.found[0]?.to?.startsAt, '2027-01-07T15:00:00.000Z');
  const sameDay = understood(
    'Push the dentist back to 4pm for 30 minutes',
    move({ time: '16:00', minutes: 30 }),
  );
  assert.match(sameDay.text, /so the day stays the same/);
  assert.deepEqual(sameDay.found[0]?.to, {
    startsAt: '2027-01-05T21:00:00.000Z',
    endsAt: '2027-01-05T21:30:00.000Z',
  });
});

void test('a move asks when its new time is missing, past or the same', () => {
  const cases: [string, ChangeDraft, RegExp][] = [
    ['Move my dentist appointment', move(), /What day and time should it move/],
    [
      'Move the dentist please',
      // The model made these up.
      move({ date: '2027-01-07', time: '15:00' }),
      /What day and time should it move/,
    ],
    [
      'Move the dentist to January 1',
      move({ date: '2027-01-01' }),
      /has already passed/,
    ],
    [
      'Move the dentist to Friday at 3pm',
      move({ date: '2027-01-07', time: '15:00' }),
      /is a Thursday, not a Friday/,
    ],
    [
      'Move the dentist to 10am',
      move({ time: '10:00' }),
      /already at that time/,
    ],
  ];
  for (const [question, draft, words] of cases) {
    const { text, action, found } = understood(question, draft);
    assert.match(text, words);
    assert.match(text, /^I can’t move “Dentist”/);
    assert.equal(found[0]?.to, null);
    assert.ok(action);
    assert.ok(
      isIncomplete({ blocks: [], records: [], readings: [], action }),
      question,
    );
  }
});

void test('when several fit, they are listed and none is chosen', () => {
  const both = [dentist, later, budget];
  for (const draft of [
    cancel(),
    cancel({ records: ['r2'] }),
    move({ date: '2027-01-09' }),
  ]) {
    const { text, action, found } = understood(
      draft.kind === 'move_appointment'
        ? 'Move the dentist to January 9'
        : 'Cancel the dentist',
      draft,
      both,
    );
    assert.match(text, /I found 2 appointments that fit\. Which one/);
    assert.deepEqual(
      found.map(({ eventId }) => eventId),
      ['event-r1', 'event-r2'],
    );
    assert.ok(
      action && isIncomplete({ blocks: [], records: [], readings: [], action }),
    );
  }
  const chosen = (question: string, draft: ChangeDraft, earlier?: string[]) =>
    understood(question, draft, both, earlier).found.map(
      ({ eventId }) => eventId,
    );
  // A day or an hour the person gives decides.
  assert.deepEqual(
    chosen('Cancel the dentist on Thursday', cancel({ records: ['r2'] })),
    ['event-r2'],
  );
  assert.deepEqual(
    chosen('Cancel the 2pm dentist', cancel({ records: ['r2'] })),
    ['event-r2'],
  );
  assert.deepEqual(
    chosen('The one on January 7', cancel({ day: '2027-01-07' }), [
      'Cancel the dentist',
    ]),
    ['event-r2'],
  );
  // A day only the model gave does not.
  assert.equal(
    chosen('Cancel the dentist', cancel({ day: '2027-01-07' })).length,
    2,
  );
  const many = Array.from({ length: 7 }, (_, index) =>
    at(`r${index + 1}`, 'Tutoring', `2027-01-1${index}T15:00:00.000Z`),
  );
  const { text, found } = understood('Cancel tutoring', cancel(), many);
  assert.equal(found.length, 5);
  assert.match(text, /I found 7 .* Here are the first 5/);
});

void test('of two that were named, the one with more of the words is meant', () => {
  const both = { records: ['r3', 'r4'] };
  assert.match(
    understood('Cancel the planning meeting', cancel(both)).text,
    /Someone else made “Planning meeting”/,
  );
  assert.equal(
    understood('Cancel the budget meeting', cancel(both)).found[0]?.eventId,
    'event-r3',
  );
  // One is theirs to cancel and the other is not: still not a guess.
  const { text, action, found, about } = understood(
    'Cancel the meeting',
    cancel(both),
  );
  assert.match(text, /I found 2 appointments that fit\. Which one/);
  assert.deepEqual([found, about], [[], ['event-r3', 'event-r4']]);
  assert.ok(
    action && isIncomplete({ blocks: [], records: [], readings: [], action }),
  );
});

void test('one that only the model matched is to be checked', () => {
  const check = /Check that this is the one you mean/;
  assert.match(understood('Cancel my teeth thing', cancel()).text, check);
  assert.doesNotMatch(understood('Cancel the dentist', cancel()).text, check);
});

void test('nothing is offered for what was not found, is over or was made up', () => {
  for (const records of [[], ['r9']]) {
    const { text, action, found } = understood(
      'Cancel the haircut',
      cancel({ records }),
    );
    assert.match(
      text,
      /could not find that appointment .* nothing has changed/,
    );
    assert.deepEqual(found, []);
    assert.ok(action);
  }
  const { text, found } = understood('Cancel the dentist', cancel(), [
    at('r1', 'Dentist', '2027-01-02T10:00:00.000Z', 'nobody'),
  ]);
  assert.match(text, /is over or already cancelled/);
  assert.deepEqual(found, []);
});

void test('only the organizer is offered a move; an invitee may answer', () => {
  const invited = understood(
    'Cancel the planning meeting',
    cancel({ records: ['r4'] }),
    [dentist, planning],
  );
  assert.match(invited.text, /Someone else made “Planning meeting”/);
  assert.equal(invited.action, null);
  assert.deepEqual(invited.about, ['event-r4']);
  const own = understood('Accept the dentist', reply({ records: ['r1'] }));
  assert.match(own.text, /You made “Dentist”/);
  assert.equal(own.action, null);

  const accepted = understood(
    'Accept the planning meeting',
    reply({ response: 'accepted' }),
  );
  assert.equal(accepted.found[0]?.response, 'accepted');
  assert.match(
    accepted.text,
    /I can answer the invitation to “Planning meeting” .* with “Accept”\./,
  );
  const open = understood('Answer the planning invitation', reply());
  assert.match(open.text, /How would you like to answer/);
  assert.equal(open.found[0]?.response, null);
});

void test('what Ask leaves out is said', () => {
  assert.match(
    understood('Cancel every dentist appointment', cancel()).text,
    /for one appointment only\. For more than that, use Calendar/,
  );
  assert.match(
    understood(
      'Cancel the dentist and tell Ana',
      cancel({ extras: ['people'] }),
    ).text,
    /can’t invite people or write to them/,
  );
});

void test('an answer kept from before reads as it did', () => {
  const { actions, ...record } = dentist.reference;
  assert.deepEqual(actions, ['move_appointment', 'cancel_appointment']);
  const kept = {
    blocks: [],
    records: [record],
    readings: [],
    action: { kind: 'add_appointment', appointment: null },
  } as unknown as AskAnswer;
  const whole = wholeAnswer(kept);
  assert.deepEqual(whole.records[0]?.actions, []);
  assert.deepEqual(whole.action?.found, []);
  assert.ok(isIncomplete(kept));
  delete kept.action;
  assert.equal(wholeAnswer(kept).action, null);
  assert.ok(!isIncomplete(kept));
});
