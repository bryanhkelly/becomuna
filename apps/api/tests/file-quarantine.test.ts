import assert from 'node:assert/strict';
import test from 'node:test';
import {
  requireCleanObject,
  type ScanDecision,
} from '../src/modules/files/quarantine.js';
import type { StoredObject } from '../src/modules/files/storage.js';

const object: StoredObject = {
  organizationId: '10000000-0000-4000-8000-000000000001',
  assetId: '20000000-0000-4000-8000-000000000001',
  contentType: 'application/pdf',
  size: 32,
  sha256: 'a'.repeat(64),
};

const clean: ScanDecision = {
  provider: 'test-scanner',
  reference: 'test-evidence',
  sha256: object.sha256,
  verdict: 'clean',
};

void test('clearance binds to the exact object digest', async () => {
  const result = await requireCleanObject(
    {
      scan: (input) => {
        assert.ok(Object.isFrozen(input));
        assert.deepEqual(input, object);
        return Promise.resolve(clean);
      },
    },
    object,
  );
  assert.deepEqual(result, clean);
});

void test('quarantine refuses missing or mismatched evidence', async () => {
  const decisions: ScanDecision[] = [
    { ...clean, verdict: 'infected' },
    { ...clean, verdict: 'indeterminate' },
    { ...clean, sha256: 'b'.repeat(64) },
    { ...clean, reference: '' },
    { ...clean, provider: ' ' },
  ];
  for (const decision of decisions) {
    await assert.rejects(
      requireCleanObject({ scan: () => Promise.resolve(decision) }, object),
      /quarantine clearance/,
    );
  }
  const scanner = {
    scan: () => Promise.reject(new Error('Scanner unavailable')),
  };
  const rejected = requireCleanObject(scanner, object);
  await assert.rejects(rejected, /Scanner unavailable/);
});
