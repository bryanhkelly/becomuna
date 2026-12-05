import assert from 'node:assert/strict';
import test from 'node:test';
import {
  currentAttendance,
  representedRecords,
} from '../src/lib/learner-records.js';

void test('academic records retain only the selected subject', () => {
  assert.deepEqual(
    representedRecords([{ learnerId: 'one' }, { learnerId: 'two' }], 'two'),
    [{ learnerId: 'two' }],
  );
});

void test('attendance excludes superseded and other-subject records', () => {
  const current = {
    learnerId: 'one',
    isCurrent: true,
    attendanceDate: '2026-12-04',
  };
  assert.deepEqual(
    currentAttendance(
      [
        { ...current, isCurrent: false },
        { ...current, learnerId: 'two' },
        current,
      ],
      'one',
    ),
    [current],
  );
});
