import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classTreatment,
  formatGradePoints,
  parseGradePoints,
} from '../src/lib/grade-average.js';

void test('reads points and grades left out of the average', () => {
  assert.deepEqual(parseGradePoints('A, 4\nA-, 3.7\n\nF, 0\nP'), {
    items: [
      { grade: 'A', points: '4' },
      { grade: 'A-', points: '3.7' },
      { grade: 'F', points: '0' },
      { grade: 'P' },
    ],
  });
});

void test('writes a published list back as it was typed', () => {
  const text = 'A, 4\nF, 0\nP';
  const parsed = parseGradePoints(text);
  assert.ok('items' in parsed);
  assert.equal(
    formatGradePoints(
      parsed.items.map(({ grade, points }) => ({
        grade,
        points: points ?? null,
      })),
    ),
    text,
  );
});

void test('refuses lists that would mislead', () => {
  for (const text of [
    '',
    'P\nW',
    'A, 4\na, 3',
    'A, four',
    'A,',
    'A, 101',
    'A, -1',
    ', 4',
  ])
    assert.ok('error' in parseGradePoints(text), text);
});

void test('says why a class is not in the average', () => {
  const item = { credits: '3', points: '4' };
  assert.equal(
    classTreatment({ ...item, treatment: 'counted' }),
    '4 points, 3 credits',
  );
  assert.match(
    classTreatment({ ...item, credits: null, treatment: 'needs_credits' }),
    /no credits set/,
  );
});
