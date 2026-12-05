import assert from 'node:assert/strict';
import test from 'node:test';
import type { Principal } from '../src/foundation/context.js';
import { projectRestrictedRecords } from '../src/modules/sis/restricted-records.js';

const rows = [
  {
    record_type: 'health_visit',
    record_id: 'health',
    state: 'recorded',
    details: { narrative: 'private' },
  },
  {
    record_type: 'support_plan',
    record_id: 'support',
    state: 'active',
    details: { narrative: 'private' },
  },
  {
    record_type: 'safeguarding_case',
    record_id: 'case',
    state: 'open',
    details: { narrative: 'private' },
  },
];
function principal(
  actor: string,
  subject: string,
  kind: string,
  purpose: string | null,
  capabilities: string[] = [],
) {
  return {
    actorPersonId: actor,
    representedPersonId: subject,
    grantKind: kind,
    purpose,
    workspace: { capabilities } as Principal['workspace'],
  };
}

void test('learner receives no internal narratives or safeguarding case rows', () => {
  const result = projectRestrictedRecords(
    principal('learner', 'learner', 'self', null),
    'learner',
    rows,
  );
  assert.deepEqual(
    result.map((row) => [row.recordId, row.details]),
    [
      ['health', {}],
      ['support', {}],
    ],
  );
});

void test('guardian projection is purpose-bound even with dual staff roles', () => {
  const guardian = principal(
    'adult',
    'learner',
    'delegated_representation',
    'health',
    ['write_safeguarding', 'read_student_support', 'read_student_health'],
  );
  assert.deepEqual(
    projectRestrictedRecords(guardian, 'learner', rows),
    [
      {
        recordType: 'health_visit',
        recordId: 'health',
        state: 'recorded',
        details: {},
      },
    ],
  );
  assert.deepEqual(projectRestrictedRecords(guardian, 'other', rows), []);
});

void test('staff details require their own context and exact permission', () => {
  assert.deepEqual(
    projectRestrictedRecords(
      principal('staff', 'staff', 'self', null, ['read_student_support']),
      'learner',
      rows,
    ).map((row) => [row.recordId, row.details]),
    [['support', { narrative: 'private' }]],
  );
  assert.deepEqual(
    projectRestrictedRecords(
      principal('staff', 'staff', 'self', null, ['read_learner']),
      'learner',
      rows,
    ),
    [],
  );
});
