import assert from 'node:assert/strict';
import test from 'node:test';
import {
  currentAttendance,
  representedRecords,
  returnedSupersededTranscripts,
  transcriptGradeLabel,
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

void test('transcript grades display policy results without deriving credit', () => {
  assert.equal(transcriptGradeLabel({ grade: 'A-' }), 'A-');
  assert.equal(transcriptGradeLabel({ grade: 0 }), '0');
  assert.equal(transcriptGradeLabel('W'), 'W');
  assert.equal(
    transcriptGradeLabel({ internal: 'private' }),
    'Grade format unavailable',
  );
  assert.equal(transcriptGradeLabel(null), 'Grade format unavailable');
});

void test('transcript supersession requires an issued successor for the same student', () => {
  const first = {
    id: 'first',
    learnerId: 'one',
    studentRecordId: 'student-one',
    issuedAt: '2026-12-04T12:00:00Z',
    supersedesId: null,
  };
  const corrected = {
    ...first,
    id: 'corrected',
    supersedesId: 'first',
  };
  assert.deepEqual(returnedSupersededTranscripts([first]), new Set());
  assert.deepEqual(
    returnedSupersededTranscripts([first, corrected]),
    new Set(['first']),
  );
  assert.deepEqual(
    returnedSupersededTranscripts([
      first,
      { ...corrected, learnerId: 'two' },
      { ...corrected, id: 'pending', issuedAt: null },
      { ...corrected, id: 'foreign', studentRecordId: 'student-two' },
    ]),
    new Set(),
  );
});
