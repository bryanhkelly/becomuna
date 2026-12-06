import assert from 'node:assert/strict';
import { test } from 'node:test';
import { relativeLinks, validateDocs } from './check-docs.mjs';

function fixture(change = () => {}) {
  const state = {
    schemaVersion: 1,
    initiative: 'test',
    integrationBranch: 'integration/test',
    work: [
      {
        id: 'WS-A',
        status: 'queued',
        title: 'A',
        dependsOn: [],
        pullRequests: [1],
        spec: 'work/A.md',
      },
    ],
    deferred: [],
  };
  const files = {
    'README.md': '[docs](docs/README.md)',
    'AGENTS.md': '[docs](docs/README.md)',
    'docs/README.md': '[work](development/work/A.md)',
    'docs/development/work/A.md': '# WS-A: A\n\n## Outcome\n\n## Acceptance',
  };
  change(state, files);
  files['docs/development/STATE.json'] = JSON.stringify(state);
  return validateDocs(Object.keys(files), (path) => files[path]);
}

test('valid state and referenced work pass', () => {
  assert.deepEqual(fixture().errors, []);
});

test('broken links, missing spec and retired work fail', () => {
  const result = fixture((state, files) => {
    state.work[0].status = 'completed';
    state.work[0].spec = 'work/MISSING.md';
    files['docs/README.md'] = '[missing](not-there.md)';
  });
  assert.ok(result.errors.some((e) => e.includes('broken local link')));
  assert.ok(result.errors.some((e) => e.includes('invalid active status')));
  assert.ok(result.errors.some((e) => e.includes('missing specification')));
  assert.ok(result.errors.some((e) => e.includes('unregistered active work')));
});

test('duplicate identifiers, missing dependencies and cycles fail', () => {
  const result = fixture((state) => {
    state.work[0].dependsOn = ['WS-A', 'WS-MISSING'];
    state.deferred.push({ id: 'WS-A', reason: 'duplicate', pullRequests: [] });
  });
  assert.ok(result.errors.some((e) => e.includes('duplicate WS-A')));
  assert.ok(result.errors.some((e) => e.includes('dependency cycle')));
  assert.ok(result.errors.some((e) => e.includes('missing active dependency')));
});

test('blocked records need a reason and product/log headings are required', () => {
  const result = fixture((state, files) => {
    state.work[0].status = 'blocked';
    files['docs/product/A.md'] = '# A';
    files['docs/development/log/2026-12/2026-11-01-a.md'] = '# A';
  });
  assert.ok(result.errors.some((e) => e.includes('requires blocker')));
  assert.ok(result.errors.some((e) => e.includes('missing Business rules')));
  assert.ok(result.errors.some((e) => e.includes('month mismatch')));
  assert.ok(result.errors.some((e) => e.includes('missing Verification')));
});

test('ignore links in code, external URLs and heading-only references', () => {
  assert.deepEqual(
    relativeLinks(
      '[a](a.md#heading) [b](https://example.com) [c](#heading)\n`[d](no.md)`\n```sh\n[e](no.md)\n```',
    ),
    ['a.md'],
  );
});

test('directory links may have a trailing slash', () => {
  const result = fixture((state, files) => {
    files['docs/README.md'] = '[work directory](development/work/)';
  });
  assert.deepEqual(result.errors, []);
});

test('in-progress assignment requires an identified owner', () => {
  const result = fixture((state) => {
    state.work[0].status = 'in_progress';
  });
  assert.ok(result.errors.some((e) => e.includes('requires assigned owner')));
});
