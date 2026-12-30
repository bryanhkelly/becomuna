import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  localMoment,
  momentOf,
  readDoseDates,
  requirementGrades,
} from '../src/lib/student-care-records.js';

void test('dose dates are read one per line and refused when unclear', () => {
  assert.deepEqual(readDoseDates('2024-08-15\n 2025-01-10 \n'), {
    dates: ['2024-08-15', '2025-01-10'],
  });
  assert.deepEqual(readDoseDates('  '), { dates: [] });
  for (const value of ['08/15/2024', '2024-02-30', '2024-13-01', 'soon'])
    assert.match(readDoseDates(value).problem ?? '', /year-month-day/, value);
  assert.match(readDoseDates('2024-08-15, 2024-08-15').problem ?? '', /twice/);
  const eleven = Array.from(
    { length: 11 },
    (_, index) => `2024-01-${String(index + 1).padStart(2, '0')}`,
  ).join('\n');
  assert.match(readDoseDates(eleven).problem ?? '', /at most 10/);
});

void test('a requirement says which grades it is for', () => {
  const cases: [number | null, number | null, string][] = [
    [null, null, 'Every grade'],
    [7, null, 'Grade 7 and up'],
    [null, 0, 'Up to Kindergarten'],
    [7, 7, 'Grade 7'],
    [-1, 5, 'Pre-kindergarten to Grade 5'],
  ];
  for (const [fromGrade, toGrade, words] of cases)
    assert.equal(requirementGrades({ fromGrade, toGrade }), words);
});

void test('a date and time field keeps the minute it showed', () => {
  const at = new Date('2026-03-08T17:05:00.000Z');
  assert.equal(momentOf(localMoment(at)), at.toISOString());
  assert.throws(() => momentOf(''), /date and time/);
});
