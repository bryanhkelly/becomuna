import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addPoints,
  criterionDrafts,
  rubricBody,
  rubricProblem,
  scoreDrafts,
  scoreProblems,
  scoresBody,
  type RubricCriterion,
} from '../src/lib/rubrics.js';

const criteria: RubricCriterion[] = [
  { id: 'a', title: 'Content', description: 'Clear', points: '12.50' },
  { id: 'b', title: 'Delivery', description: null, points: '7.5' },
];

void test('criteria must be named, scored and add up to the work', () => {
  const drafts = criterionDrafts(criteria);
  assert.equal(rubricProblem(drafts, '20.000000'), undefined);
  assert.equal(rubricProblem([], '20'), undefined);
  assert.match(rubricProblem(drafts, '25') ?? '', /add up to 20 .* worth 25/);
  const [first, second] = drafts;
  assert.ok(first && second);
  assert.match(
    rubricProblem([{ ...first, title: ' ' }, second], '20') ?? '',
    /Name/,
  );
  for (const points of ['', '0', '-1', '1e1', 'ten', '1.1234567'])
    assert.match(
      rubricProblem([{ ...first, points }, second], '20') ?? '',
      /above zero/,
    );
  assert.deepEqual(rubricBody(drafts), [
    { title: 'Content', description: 'Clear', points: '12.5' },
    { title: 'Delivery', points: '7.5' },
  ]);
});

void test('scores add up without rounding noise', () => {
  assert.equal(addPoints(['0.1', '0.2']), 0.3);
  assert.equal(addPoints(['', ' 4 ']), 4);
});

void test('every criterion needs a score within its points', () => {
  const drafts = scoreDrafts(criteria, [
    { criterionId: 'a', points: '10.00', feedback: 'Strong' },
    { criterionId: 'earlier version', points: '1', feedback: null },
  ]);
  assert.deepEqual(drafts, [
    { criterionId: 'a', points: '10', feedback: 'Strong' },
    { criterionId: 'b', points: '', feedback: '' },
  ]);
  assert.deepEqual(scoreProblems(criteria, drafts), {
    b: 'Enter 0 to 7.5 points.',
  });
  const set = (points: string) =>
    drafts.map((row) => (row.criterionId === 'b' ? { ...row, points } : row));
  assert.ok(scoreProblems(criteria, set('8'))['b']);
  assert.deepEqual(scoreProblems(criteria, set('0')), {});
  assert.deepEqual(scoresBody(set('7.5')), [
    { criterionId: 'a', points: '10', feedback: 'Strong' },
    { criterionId: 'b', points: '7.5' },
  ]);
});
