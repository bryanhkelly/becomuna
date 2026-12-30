import assert from 'node:assert/strict';
import test from 'node:test';
import {
  questionError,
  readQuestion,
  referenceStatus,
} from '../src/lib/admission-questions.js';
import { checklistState } from '../src/lib/application-checklist.js';

void test('a question needs words, a kind and real choices', () => {
  const form = {
    prompt: ' Degree ',
    kind: 'choice',
    options: '',
    required: true,
  };
  const read = (
    change: Partial<typeof form>,
    others: { prompt: string }[] = [],
  ) => readQuestion({ ...form, ...change }, others);
  assert.deepEqual(read({ options: 'Associate\n\n Bachelor ' }), {
    question: {
      prompt: 'Degree',
      kind: 'choice',
      options: ['Associate', 'Bachelor'],
      required: true,
    },
  });
  // Choices left over from another kind are dropped.
  assert.deepEqual(read({ kind: 'short', options: 'a\nb' }), {
    question: { prompt: 'Degree', kind: 'short', options: [], required: true },
  });
  for (const [change, field] of [
    [{ prompt: ' ' }, 'prompt'],
    [{ kind: 'toString' }, 'kind'],
    [{ options: 'One' }, 'options'],
    [{ options: 'One\none' }, 'options'],
  ] as const) {
    const result = read(change);
    assert.equal('field' in result && result.field, field);
  }
  assert.ok('error' in read({ kind: 'short' }, [{ prompt: 'degree' }]));
});

void test('a required answer is needed only when signing', () => {
  const short = { kind: 'short', required: true } as const;
  assert.equal(questionError(short, '', false), undefined);
  assert.match(questionError(short, ' ', true) ?? '', /before you sign/);
  assert.match(questionError(short, 'x'.repeat(301), false) ?? '', /300/);
  assert.equal(
    questionError({ kind: 'long', required: false }, 'x'.repeat(4000), true),
    undefined,
  );
});

void test('a reference says who has it', () => {
  const waiting = {
    state: 'requested',
    open: true,
    emailState: 'sent',
  } as const;
  assert.equal(referenceStatus(waiting).label, 'Waiting for a reply');
  assert.equal(
    referenceStatus({ ...waiting, emailState: 'not_delivered' }).tone,
    'danger',
  );
  assert.equal(referenceStatus({ ...waiting, open: false }).label, 'Closed');
  const line = { item: 'references', status: 'waiting', openCount: 1 } as const;
  assert.equal(checklistState(line).label, 'Waiting for a reply');
  assert.equal(
    checklistState({ ...line, item: 'decision' }).label,
    'With the school',
  );
});
