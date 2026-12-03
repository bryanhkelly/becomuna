import assert from 'node:assert/strict';
import test from 'node:test';
import { operationAccessProblems } from './operation-access.mjs';

const path = '/api/v1/example';
const ref = 'apps/api/tests/integration/example.test.ts';
const publicRecord = {
  operation_id: 'example',
  method: 'get',
  path,
  mode: 'public',
  workstream: 'WS-06',
  policy: 'Published data only; drafts and private data are denied.',
  test_ref: ref,
  positive: 'published content visible',
  negative: 'draft content denied',
};

function check(security, record, overrides = {}) {
  const operation = security === undefined ? {} : { security };
  return operationAccessProblems({
    openapi: {
      components: {
        securitySchemes: {
          purposeAuth: { type: 'apiKey', in: 'header', name: 'X-Purpose' },
        },
      },
    },
    operations: new Map([['example', { path, method: 'get', operation }]]),
    components: record
      ? [
          {
            id: 'BIZ-08',
            tier: 'V',
            status: 'verified',
            test_refs: [ref],
            operation_access: [record],
          },
        ]
      : [],
    activeOperations: new Map(),
    readEvidence: () => 'published content visible; draft content denied',
    ...overrides,
  });
}

test('bearer authentication remains the default', () => {
  assert.deepEqual(check([{ bearerAuth: [] }]), []);
  assert.notEqual(check(undefined).length, 0);
  assert.notEqual(check([]).length, 0);
  assert.notEqual(check([{ bearerAuth: [] }, {}]).length, 0);
});

test('public exceptions require explicit operation-level declaration and evidence', () => {
  assert.deepEqual(check([], publicRecord), []);
  assert.notEqual(check(undefined, publicRecord).length, 0);
  assert.notEqual(check([], { ...publicRecord, path: '/other' }).length, 0);
  assert.notEqual(
    check([], { ...publicRecord, negative: 'missing evidence' }).length,
    0,
  );
});

test('purpose tokens require their own declared security scheme', () => {
  const record = {
    ...publicRecord,
    mode: 'purpose-token',
    security_scheme: 'purposeAuth',
  };
  assert.deepEqual(check([{ purposeAuth: [] }], record), []);
  assert.notEqual(check([], record).length, 0);
  assert.notEqual(check([{ purposeAuth: [] }, {}], record).length, 0);
  assert.notEqual(check([{ bearerAuth: [] }], record).length, 0);
  assert.notEqual(
    check([{ purposeAuth: [] }], { ...record, security_scheme: 'unknown' })
      .length,
    0,
  );
});
