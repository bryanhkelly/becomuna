import assert from 'node:assert/strict';
import test from 'node:test';
import { childBirthDateError, childBody } from '../src/lib/children.js';
import { availableQueues } from '../src/lib/enrollment-queues.js';
import {
  confirmableScopes,
  startsGranted,
} from '../src/lib/guardian-scopes.js';

void test('a child is under 18 on the day they are added', () => {
  const today = '2026-12-28';
  assert.equal(childBirthDateError('2017-05-01', today), undefined);
  assert.equal(childBirthDateError('2026-12-28', today), undefined);
  assert.equal(childBirthDateError('2008-12-29', today), undefined);
  assert.match(childBirthDateError('2008-12-28', today) ?? '', /18 or older/);
  assert.match(childBirthDateError('2027-01-01', today) ?? '', /future/);
  assert.match(childBirthDateError('', today) ?? '', /Enter/);
});

void test('a child is sent with trimmed names and a known relationship', () => {
  const input = {
    givenName: ' Lena ',
    familyName: 'Hopper ',
    birthDate: '2017-05-01',
    relationship: 'parent',
  };
  assert.deepEqual(childBody(input), {
    ...input,
    givenName: 'Lena',
    familyName: 'Hopper',
  });
  assert.equal(childBody({ ...input, relationship: 'toString' }), undefined);
});

void test('only a site leader is offered health, custody and support', () => {
  const keys = (all: boolean) => confirmableScopes(all).map(({ key }) => key);
  for (const key of ['health', 'custody', 'support'] as const) {
    assert.ok(keys(true).includes(key));
    assert.ok(!keys(false).includes(key));
  }
  assert.ok(!keys(true).includes('enrollment'));
  // Records are open to a confirmed guardian unless staff untick them.
  assert.deepEqual(keys(false).filter(startsGranted), [
    'academic_records',
    'credentials',
  ]);
});

void test('enrollment staff see the guardians waiting to be confirmed', () => {
  assert.ok(availableQueues(['write_enrollment'], 'op').includes('guardians'));
  assert.ok(
    !availableQueues(['read_student_health'], 'op').includes('guardians'),
  );
});
