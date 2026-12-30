import assert from 'node:assert/strict';
import test from 'node:test';
import {
  attendanceChoices,
  codeMeaning,
  codeMeanings,
} from '../src/lib/attendance-codes.js';

const tardy = {
  codeId: 'c1',
  code: 'TE',
  name: 'Tardy excused',
  state: 'late',
  excused: true,
} as const;

void test('a day can be marked by state or by a school code', () => {
  const choices = attendanceChoices([tardy]);
  assert.deepEqual(
    choices.map((choice) => choice.label),
    ['Present', 'Late', 'Partial', 'Absent', 'Excused', 'TE · Tardy excused'],
  );
  assert.deepEqual(choices.at(-1), {
    value: 'c1',
    label: 'TE · Tardy excused',
    state: 'late',
    codeId: 'c1',
  });
  assert.equal(attendanceChoices([]).length, 5);
});

void test('each meaning is one state and excuse', () => {
  assert.equal(codeMeaning(tardy), 'Late, excused');
  const pairs = codeMeanings.map((item) => `${item.state}:${item.excused}`);
  assert.equal(new Set(pairs).size, codeMeanings.length);
});
