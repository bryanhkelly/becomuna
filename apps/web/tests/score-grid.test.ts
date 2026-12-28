import assert from 'node:assert/strict';
import test from 'node:test';
import {
  scoreCell,
  scoreChanges,
  scoredByHand,
  scoreKey,
  type ScoreRow,
} from '../src/lib/score-grid.js';

const item = { id: 'i', title: 'Quiz', maxPoints: '50.000000', countsAt: null };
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
    assert.equal(scoreCell(fixed, '10', undefined).editable, undefined);
  }
  const untouched = { ...row, disposition: null, points: null };
  assert.equal(scoreCell(untouched, undefined, undefined).value, '');
  assert.equal(scoreCell(untouched, '5', undefined).state, 'draft');
});

void test('the grid holds hand-scored work, newest first', () => {
  const at = (id: string, source: string, countsAt: string | null) => ({
    ...item,
    id,
    source,
    countsAt,
  });
  assert.deepEqual(
    scoredByHand([
      at('undated', 'assignment', null),
      at('old', 'manual', '2026-01-01T00:00:00.000Z'),
      at('test', 'assessment', '2026-03-01T00:00:00.000Z'),
      at('new', 'manual', '2026-02-01T00:00:00.000Z'),
    ]).map(({ id }) => id),
    ['new', 'old', 'undated'],
  );
});
