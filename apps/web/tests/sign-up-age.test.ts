import assert from 'node:assert/strict';
import test from 'node:test';
import { signUpAge } from '../src/lib/sign-up-age.js';

void test('a birth date decides who asks a parent, who names one and who does neither', () => {
  const today = '2026-12-30';
  for (const [birthDate, age] of [
    ['2013-12-31', 'child'],
    ['2013-12-30', 'teen'],
    ['2008-12-31', 'teen'],
    ['2008-12-30', 'adult'],
    ['1950-02-01', 'adult'],
    ['2026-12-31', undefined],
    ['1900-01-01', undefined],
    ['', undefined],
  ] as const)
    assert.equal(signUpAge(birthDate, today), age, birthDate);
});
