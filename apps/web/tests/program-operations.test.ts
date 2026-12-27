import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextPolicyRevision } from '../src/lib/class-completion.js';
import { availableQueues } from '../src/lib/enrollment-queues.js';
import { deploymentsByOffering } from '../src/lib/program-detail.js';
import { schoolOperationsItems } from '../src/lib/school-operations-entries.js';

void test('an offering lists every place any of its versions runs', () => {
  const grouped = deploymentsByOffering(
    [
      { offeringId: 'day', offeringVersionId: 'day-1' },
      { offeringId: 'day', offeringVersionId: 'day-2' },
      { offeringId: 'evening', offeringVersionId: 'evening-1' },
    ],
    [
      { id: 'a', name: 'Fall', offeringVersionId: 'day-1' },
      { id: 'b', name: 'Spring', offeringVersionId: 'day-2' },
      { id: 'c', name: 'Another program', offeringVersionId: 'other' },
    ],
  );
  assert.deepEqual(
    grouped.get('day')?.map((item) => item.name),
    ['Fall', 'Spring'],
  );
  assert.equal(grouped.has('evening'), false);
});

void test('enrollment queues follow the authority each one needs', () => {
  assert.deepEqual(availableQueues(['write_enrollment'], 'operation'), [
    'inquiries',
    'applications',
    'course-changes',
  ]);
  assert.deepEqual(availableQueues(['write_student_health'], 'operation'), [
    'applications',
    'health',
  ]);
  assert.deepEqual(availableQueues(['write_enrollment'], ''), ['applications']);
});

void test('publishing a policy name again makes its next revision', () => {
  const policies = [
    { code: 'hours', revision: 1 },
    { code: 'hours', revision: 3 },
  ];
  assert.equal(nextPolicyRevision(policies, 'hours'), 4);
  assert.equal(nextPolicyRevision(policies, 'taught'), 1);
});

void test('Operations offers only the school administration a person may do', () => {
  assert.deepEqual(schoolOperationsItems(['manage_organization']), []);
  assert.deepEqual(
    schoolOperationsItems(['write_enrollment']).map((item) => item.id),
    ['enrollment', 'field-trips'],
  );
});
