import assert from 'node:assert/strict';
import test from 'node:test';
import {
  shareEnd,
  shareEndProblem,
  shareOptionValue,
} from '../src/lib/record-sharing.js';

const now = Date.parse('2026-12-30T12:00:00.000Z');
const latest = '2027-02-01T12:00:00.000Z';

void test('a teacher of two classes is two choices', () => {
  const option = {
    classEnrollmentId: 'math',
    classId: 'math-class',
    classTitle: 'Math',
    granteeId: 'tia',
    granteeName: 'Tia Staff',
    latestValidTo: latest,
  };
  assert.notEqual(
    shareOptionValue(option),
    shareOptionValue({ ...option, classEnrollmentId: 'art' }),
  );
});

void test('a share ends in the future and no later than the choice allows', () => {
  assert.equal(shareEnd(latest, latest, now), latest);
  assert.throws(
    () => shareEnd('2026-12-29T12:00', latest, now),
    /still to come/,
  );
  assert.throws(
    () => shareEnd('2027-02-01T12:01:00.000Z', latest, now),
    /no later than/,
  );
  assert.match(shareEndProblem('') ?? '', /valid date/);
});
