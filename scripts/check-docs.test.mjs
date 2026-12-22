import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  relativeLinks,
  validateDocs,
  validateStateMigrations,
} from './check-docs.mjs';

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

test('state migration claims must agree with the manifest and the primary sequence', () => {
  const manifest = JSON.stringify({
    migrations: [
      { version: '0129-calendar' },
      { version: '0130-roster' },
      { version: '0131-purchases' },
    ],
  });
  const sequence = [
    '**Allocated and applied:** `0129-calendar` (applied).',
    '**Allocated and applied:** `0130-roster` (applied).',
    '**Allocated:** `0131-purchases`. It is **not applied to primary**.',
    '**Next manifest id:** `0132`.',
  ].join('\n\n');
  const withClaims = (text, register = sequence) =>
    fixture((state, files) => {
      state.baseline = { migrationAllocation: text };
      files['packages/database/schema/migrations/manifest.json'] = manifest;
      files['docs/api/phases/PRIMARY-MIGRATION-SEQUENCE.md'] = register;
    }).errors;

  assert.deepEqual(
    withClaims(
      '0129 through 0130 are applied to primary. 0131 is registered, not applied to primary. Next manifest id 0132.',
    ),
    [],
  );
  const stale = withClaims(
    '0130 and 0131 are registered, not applied to primary. Next is 0131.',
  );
  assert.ok(stale.some((e) => e.includes('says 0130 is not applied')));
  assert.ok(stale.some((e) => e.includes('says next id 0131')));
  assert.ok(!stale.some((e) => e.includes('0131 is not applied')));
  const early = withClaims('0129 to 0131 are applied to primary.');
  assert.ok(early.some((e) => e.includes('says 0131 is applied')));
  // An "Allocated" entry that states its primary application counts as applied.
  const stated = sequence.replace(
    'It is **not applied to primary**.',
    'Applied to primary on 2026-12-18.',
  );
  assert.deepEqual(
    withClaims('0129 to 0131 are applied to primary.', stated),
    [],
  );
});

test('a migration that may be applied to primary is not recorded as applied', () => {
  const files = {
    'packages/database/schema/migrations/manifest.json': JSON.stringify({
      migrations: [{ version: '0001-a' }, { version: '0002-b' }],
    }),
    'docs/api/phases/PRIMARY-MIGRATION-SEQUENCE.md': [
      '**Allocated and applied:** `0001-a` (applied).',
      '',
      '**Allocated:** `0002-b`. Not applied to primary.',
      '',
      '**Allocated:** `0003-c`. It only adds, so it may be applied to primary before the API.',
      '',
      '**Next manifest id:** `0003`.',
    ].join('\n'),
  };
  const known = new Set(Object.keys(files));
  const read = (path) => files[path];
  assert.deepEqual(
    validateStateMigrations(
      {
        note: '0002-b is registered, not applied to primary. Next manifest id 0003.',
      },
      read,
      known,
    ),
    [],
  );
  assert.equal(
    validateStateMigrations(
      { note: '0001-a is not applied to primary.' },
      read,
      known,
    ).length,
    1,
  );
});
