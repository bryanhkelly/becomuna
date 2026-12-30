import assert from 'node:assert/strict';
import test from 'node:test';
import {
  pointsWork,
  scoreCell,
  scoreChanges,
  scoreKey,
  type ScoreItem,
  type ScoreRow,
} from '../src/lib/score-grid.js';

const item: ScoreItem = {
  id: 'i',
  title: 'Quiz',
  maxPoints: '50.000000',
  countsAt: null,
  source: 'manual',
  gradeCategory: null,
  extraCredit: false,
};
const row: ScoreRow = {
  itemId: 'i',
  classEnrollmentId: 'e',
  givenName: 'Ada',
  familyName: 'Learner',
  submitted: false,
  expectedHead: 1,
  disposition: 'scored',
  points: '40.000000',
  releasedAt: null,
};
const draft = (value: string) => ({ [scoreKey('e', 'i')]: value });

void test('only changed, valid scores are saved', () => {
  assert.deepEqual(scoreChanges([item], [row], draft('40')).changes, []);
  assert.deepEqual(scoreChanges([item], [row], draft('0')).changes, [
    { itemId: 'i', classEnrollmentId: 'e', points: '0', expectedHead: 1 },
  ]);
  for (const wrong of ['', '51', '-1', '1e1', '007']) {
    const result = scoreChanges([item], [row], draft(wrong));
    assert.deepEqual(result.changes, [], wrong);
    assert.equal(Object.keys(result.errors).length, 1, wrong);
  }
});

void test('submitted, missing and excused results are not typed over', () => {
  for (const fixed of [
    { ...row, submitted: true },
    { ...row, disposition: 'missing' as const, points: null },
    { ...row, disposition: 'excused' as const, points: null },
  ]) {
    assert.deepEqual(scoreChanges([item], [fixed], draft('10')).changes, []);
    assert.equal(scoreCell(item, fixed, '10', undefined).editable, undefined);
  }
  const untouched = { ...row, disposition: null, points: null };
  assert.equal(scoreCell(item, untouched, undefined, undefined).value, '');
  assert.equal(scoreCell(item, untouched, '5', undefined).state, 'draft');
});

void test('an assessment is shown but scored only from its result', () => {
  const quiz: ScoreItem = { ...item, source: 'assessment' };
  assert.deepEqual(scoreChanges([quiz], [row], draft('10')).changes, []);
  const cell = scoreCell(quiz, row, '10', undefined);
  assert.equal(cell.editable, undefined);
  assert.equal(cell.value, '40');
  const waiting = { ...row, disposition: null, points: null };
  assert.equal(
    scoreCell(quiz, waiting, undefined, undefined).displayLabel,
    'No result yet',
  );
});

void test('the grid holds work graded by points, newest first', () => {
  const at = (id: string, countsAt: string | null, more = {}): ScoreItem => ({
    ...item,
    id,
    countsAt,
    ...more,
  });
  const work = [
    at('undated', null),
    at('old', '2026-01-01T00:00:00.000Z', { gradeCategory: 'tests' }),
    at('test', '2026-03-01T00:00:00.000Z', { source: 'assessment' }),
    at('comments', '2026-04-01T00:00:00.000Z', { maxPoints: null }),
    at('new', '2026-02-01T00:00:00.000Z'),
  ];
  const ids = (category?: string) =>
    pointsWork(work, category).map(({ id }) => id);
  assert.deepEqual(ids(), ['test', 'new', 'old', 'undated']);
  assert.deepEqual(ids('tests'), ['old']);
});
