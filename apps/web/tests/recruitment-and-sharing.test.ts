import assert from 'node:assert/strict';
import test from 'node:test';
import {
  gradebookGrantBody,
  gradebookGranteeOptions,
} from '../src/lib/gradebook-sharing.js';
import { publicationHostname } from '../src/lib/professional-profile-publication.js';
import {
  prospectStatusLabel,
  recruitmentListNameError,
} from '../src/lib/recruitment.js';

const assignment = {
  assignmentId: 'ra-1',
  personId: 'teacher-1',
  givenName: 'Tess',
  familyName: 'Lee',
  roleCode: 'teacher',
  scopeKind: 'class',
  state: 'active',
  revokedAt: null,
};

void test('only active teacher assignments of other people can receive a gradebook', () => {
  const options = gradebookGranteeOptions(
    [
      assignment,
      { ...assignment, assignmentId: 'ra-2', roleCode: 'staff' },
      {
        ...assignment,
        assignmentId: 'ra-3',
        revokedAt: '2026-01-01T00:00:00Z',
      },
      { ...assignment, assignmentId: 'ra-4', personId: 'learner-1' },
    ],
    'learner-1',
  );
  assert.deepEqual(
    options.map((item) => item.value),
    ['ra-1'],
  );
  const body = gradebookGrantBody(
    {
      classEnrollmentId: 'ce-1',
      roleAssignmentId: 'ra-1',
      permission: 'write_gradebook',
      evidenceVersionId: ' ev-1 ',
      attestation: ' Covering grading duties this term. ',
      idempotencyKey: 'key-12345',
    },
    [{ classEnrollmentId: 'ce-1', classTitle: 'Algebra', operationId: 'op-1' }],
    options,
  );
  assert.equal(body.operationId, 'op-1');
  assert.equal(body.granteeLabel, 'Tess Lee');
  assert.equal(body.request.granteeId, 'teacher-1');
  assert.equal(body.request.permission, 'write_gradebook');
  assert.equal(body.request.evidenceVersionId, 'ev-1');
});

void test('recruitment wording and list names follow the database rules', () => {
  assert.equal(prospectStatusLabel('qualified'), 'Qualified');
  assert.equal(recruitmentListNameError('  '), 'Enter a list name.');
  assert.ok(recruitmentListNameError('x'.repeat(121)));
  assert.equal(recruitmentListNameError('Spring families'), undefined);
});

void test('a publication website address accepts a pasted URL', () => {
  assert.equal(
    publicationHostname('https://Learn.Example.org/about'),
    'learn.example.org',
  );
  assert.equal(publicationHostname('learn.example.org'), 'learn.example.org');
  assert.equal(publicationHostname('not a host'), undefined);
  assert.equal(publicationHostname('localhost'), undefined);
});
