import assert from 'node:assert/strict';
import test from 'node:test';
import {
  answerText,
  answerValue,
  assessmentQuestion,
  scoringKeyFacts,
} from '../src/lib/assessment-question.js';

const choice = (responseKind: string) =>
  assessmentQuestion({
    id: 'item',
    position: 2,
    maxPoints: '5',
    prompt: {
      text: 'Which are prime?',
      instructions: 'Choose with care.',
      responseKind,
      options: [
        { id: 'a', label: 'Two' },
        { id: 'b', label: 'Four' },
        { id: 'c', label: 'Five' },
      ],
    },
  });

void test('a stored choice question reads as a question with labelled answers', () => {
  const question = choice('multiple-choice');
  assert.equal(question.title, 'Which are prime?');
  assert.equal(question.instructions, 'Choose with care. Worth 5 points.');
  assert.equal(question.response.kind, 'multiple-choice');
  assert.deepEqual(answerValue(question, { value: ['a', 'c'] }), ['a', 'c']);
  assert.equal(answerText(question, { value: ['a', 'c'] }), 'Two, Five');
  assert.equal(answerText(choice('single-choice'), { value: 'b' }), 'Four');
  assert.equal(choice('true-false').response.kind, 'single-choice');
});

void test('typed answers, missing answers and older prompts stay readable', () => {
  const number = assessmentQuestion({
    id: 'n',
    position: 1,
    prompt: { text: 'How many?', responseKind: 'numeric' },
  });
  assert.equal(number.response.kind, 'numeric');
  assert.equal(answerValue(number, { value: 5 }), '5');
  assert.equal(answerText(number, null), 'No answer');
  assert.equal(answerText(number, { text: 'five' }), '{\n  "text": "five"\n}');
  const plain = assessmentQuestion({
    id: 'p',
    position: 3,
    prompt: 'Explain.',
  });
  assert.equal(plain.title, 'Explain.');
  assert.equal(plain.response.kind, 'long-text');
});

void test('a scorer sees the key in words', () => {
  assert.deepEqual(scoringKeyFacts({ answer: 'Two', criteria: 'Only one' }), [
    { label: 'Answer', value: 'Two' },
    { label: 'What to look for', value: 'Only one' },
  ]);
  assert.deepEqual(scoringKeyFacts(null), [
    { label: 'Answer', value: 'No answer key' },
  ]);
});
