import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  exitChoices,
  letterRows,
  readExitChoice,
  type ExitCode,
} from '../src/lib/school-letters.js';

const codes: ExitCode[] = [
  {
    codeId: 'a',
    code: 'W1',
    name: 'Moved in state',
    standardReason: 'transfer_state',
  },
  { codeId: 'b', code: 'W5', name: 'Home', standardReason: 'home_school' },
];

void test('codes come first and replace the standard reason they stand for', () => {
  const values = exitChoices(codes).map((item) => item.value);
  assert.deepEqual(values.slice(0, 2), ['code:a', 'code:b']);
  assert.equal(values.includes('transfer_state'), false);
  assert.equal(values.includes('transfer_private'), true);
  const left = exitChoices(codes, 'withdrawn').map((item) => item.value);
  assert.equal(left[0], 'code:b');
  assert.equal(
    left.some((value) => value === 'code:a' || value.startsWith('transfer_')),
    false,
  );
});

void test('a choice says what to send', () => {
  assert.deepEqual(readExitChoice('code:a', codes), {
    reason: 'transfer_state',
    body: { exitCodeId: 'a' },
  });
  assert.deepEqual(readExitChoice('illness', codes), {
    reason: 'illness',
    body: { standardReason: 'illness' },
  });
  for (const choice of ['', 'code:gone', 'toString', 'moved'])
    assert.equal(readExitChoice(choice, codes), undefined);
});

void test('letters export with their words', () => {
  assert.deepEqual(
    letterRows([
      {
        letterId: 'l',
        enrollmentId: 'e',
        learnerId: 'p',
        givenName: 'Ada',
        familyName: 'Lovelace',
        levelName: 'First',
        letterDate: '2026-10-01',
        missedDays: 3,
        excusedDays: 0,
        body: 'Ada has missed 3 days.',
        deliveries: [],
      },
    ])[1],
    ['Lovelace', 'Ada', 'First', '2026-10-01', 'Ada has missed 3 days.'],
  );
});
