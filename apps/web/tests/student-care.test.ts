import assert from 'node:assert/strict';
import test from 'node:test';
import { canWriteCare, visibleCareRecords } from '../src/lib/student-care.js';

void test('instructional role alone does not grant care authority', () => {
  assert.equal(canWriteCare(['read_learner'], 'safeguarding_case'), false);
  assert.equal(canWriteCare(['write_student_support'], 'health_visit'), false);
  assert.equal(canWriteCare(['write_safeguarding'], 'safeguarding_case'), true);
});

void test('learner and family views never expose safeguarding or custody rows', () => {
  const records = [
    { recordType: 'health_visit' },
    { recordType: 'support_plan' },
    { recordType: 'safeguarding_case' },
    { recordType: 'custody_hold' },
  ];
  assert.deepEqual(
    visibleCareRecords(records, 'family', []),
    records.slice(0, 2),
  );
  assert.deepEqual(
    visibleCareRecords(records, 'learner', []),
    records.slice(0, 2),
  );
  assert.deepEqual(
    visibleCareRecords(records, 'staff', ['read_student_health']),
    records.slice(0, 1),
  );
});
