import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanContext,
  prepareWritingTask,
  validateWriting,
  withoutContactDetails,
  type WritingContext,
} from '../src/modules/ai/writing-help-task.js';

const context: WritingContext = {
  requestId: 'f1000000-0000-4000-8000-000000000001',
  kind: 'program',
  action: 'draft',
  wanted: ['headline', 'summary'],
  written: { headline: 'Lead well' },
  note: 'Twelve weeks, from 1,200 dollars',
  facts: { Starts: '2027-01-18' },
  source: '',
};
const { taskDigest, request } = prepareWritingTask(context);
const answer = (change: Record<string, unknown> = {}) =>
  JSON.stringify({
    schema: 'writing-help/v1',
    taskDigest,
    fields: { headline: 'Lead your community' },
    check: ['Add the price.'],
    ...change,
  });

void test('contact details and identity numbers are taken out, dates and amounts stay', () => {
  assert.equal(
    withoutContactDetails(
      'Write to ada@example.test or call (555) 010-2030, +1 555 010 2030, 5550102030. SSN 123-45-6789.',
    ),
    'Write to [left out] or call [left out], [left out], [left out]. SSN [left out].',
  );
  for (const kept of [
    'Starts 2027-01-18 at 9:30, costs $1,200.50, room 12345',
    'Twelve weeks, 120 hours, 2027 to 2028',
  ])
    assert.equal(withoutContactDetails(kept), kept);
  assert.equal(cleanContext(context).leftOut, false);
  assert.equal(
    cleanContext({ ...context, note: 'ada@example.test' }).leftOut,
    true,
  );
});

void test('only the wanted fields, the facts and the words are sent', () => {
  const sent = JSON.parse(request.input) as Record<string, unknown>;
  assert.deepEqual(Object.keys(sent).sort(), [
    'facts',
    'note',
    'schema',
    'taskDigest',
    'wanted',
    'written',
  ]);
  assert.doesNotMatch(request.input + request.instructions, /f1000000/);
  assert.throws(() => prepareWritingTask({ ...context, wanted: ['goals'] }));
  assert.throws(() => prepareWritingTask({ ...context, action: 'summary' }));
});

void test('a draft must keep to the fields asked for, and new figures are pointed out', () => {
  assert.deepEqual(validateWriting(context, taskDigest, answer()), {
    fields: [{ name: 'headline', text: 'Lead your community' }],
    check: ['Add the price.'],
  });
  assert.deepEqual(
    validateWriting(
      context,
      taskDigest,
      answer({
        fields: { summary: 'For $1200 and 95 percent pass, from 2027-01-18.' },
        check: [],
      }),
    ).check,
    ['These figures are not in what you gave: 95.'],
  );
  for (const wrong of [
    { taskDigest: 'a'.repeat(64) },
    { fields: {} },
    { fields: { headline: ' ' } },
    { fields: { headline: 'a'.repeat(121) } },
    { fields: { outcomes: 'Not asked for' } },
    { more: true },
  ])
    assert.throws(() => validateWriting(context, taskDigest, answer(wrong)));
  assert.throws(() => validateWriting(context, taskDigest, 'Sure! Here it is'));
});
