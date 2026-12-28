import assert from 'node:assert/strict';
import test from 'node:test';
import {
  automaticRoleScope,
  nextRoleDraft,
  onlyScopeId,
  roleScopeChoices,
  showsOperation,
  structureSummary,
  type OrganizationStructure,
} from '../src/lib/organization-structure.js';

const simple: OrganizationStructure = {
  organizationId: 'org',
  multipleSites: false,
  multipleOperations: false,
  siteCount: 1,
  operationCount: 1,
  onlySiteId: 'site',
  onlyOperationId: 'operation',
  answeredAt: null,
};
const severalSites = {
  ...simple,
  multipleSites: true,
  siteCount: 2,
  onlySiteId: null,
};
const severalOperations = {
  ...simple,
  multipleOperations: true,
  operationCount: 2,
  onlyOperationId: null,
};
const kinds = (role: string, structure: OrganizationStructure | undefined) =>
  roleScopeChoices(role, structure).map((choice) => choice.value);

void test('with one of each, a role covers the most it can', () => {
  assert.deepEqual(automaticRoleScope('registrar', simple), {
    scopeKind: 'organization',
    scopeId: 'org',
  });
  assert.deepEqual(automaticRoleScope('teacher', simple), {
    scopeKind: 'operation',
    scopeId: 'operation',
  });
  assert.deepEqual(automaticRoleScope('site_leader', simple), {
    scopeKind: 'site',
    scopeId: 'site',
  });
  assert.deepEqual(automaticRoleScope('credential_issuer', simple), {
    scopeKind: 'operation',
    scopeId: 'operation',
  });
  assert.deepEqual(roleScopeChoices('teacher', simple), [
    { value: 'operation', label: 'Whole organization' },
  ]);
});

void test('the person chooses when a level is in use, unread or missing', () => {
  assert.equal(automaticRoleScope('teacher', severalSites), undefined);
  assert.equal(automaticRoleScope('teacher', severalOperations), undefined);
  assert.equal(automaticRoleScope('teacher', undefined), undefined);
  assert.equal(
    automaticRoleScope('site_leader', {
      ...simple,
      siteCount: 0,
      onlySiteId: null,
    }),
    undefined,
  );
});

void test('only the levels in use are offered', () => {
  assert.deepEqual(kinds('teacher', undefined), ['operation', 'site', 'class']);
  assert.deepEqual(roleScopeChoices('teacher', severalSites), [
    { value: 'operation', label: 'Whole organization' },
    { value: 'site', label: 'Site' },
    { value: 'class', label: 'Class' },
  ]);
  // The organization already covers its only operation.
  assert.equal(kinds('registrar', severalSites).includes('operation'), false);
  // Safety roles never apply to one site.
  assert.deepEqual(kinds('safeguarding_team', severalSites), ['organization']);
  // With several operations, a teacher's only site is still a real choice.
  assert.ok(kinds('teacher', severalOperations).includes('operation'));
  assert.ok(kinds('teacher', severalOperations).includes('site'));
});

void test('a new role takes a place it can apply, with the only record filled in', () => {
  const draft = { roleCode: '', scopeKind: 'organization', scopeId: 'org' };
  assert.deepEqual(
    nextRoleDraft(draft, { ...draft, roleCode: 'teacher' }, simple, 'org'),
    { roleCode: 'teacher', scopeKind: 'operation', scopeId: 'operation' },
  );
  const teacher = {
    roleCode: 'teacher',
    scopeKind: 'operation',
    scopeId: 'operation',
  };
  assert.equal(
    nextRoleDraft(
      teacher,
      { ...teacher, scopeKind: 'site' },
      severalSites,
      'org',
    ).scopeId,
    '',
  );
  assert.equal(
    nextRoleDraft(teacher, { ...teacher, roleCode: 'registrar' }, simple, 'org')
      .scopeId,
    'org',
  );
  assert.equal(onlyScopeId('class', simple), '');
});

void test('the header names an operation only when there are several', () => {
  assert.equal(showsOperation(1, simple), false);
  assert.equal(showsOperation(1, undefined), false);
  assert.equal(showsOperation(2, undefined), true);
  assert.equal(showsOperation(1, severalOperations), true);
});

void test('the setup answers read in a few words', () => {
  assert.equal(structureSummary(simple), 'Not answered yet');
  assert.equal(
    structureSummary({ ...simple, answeredAt: '2026-12-28T00:00:00Z' }),
    'One location, run as one organization',
  );
});
