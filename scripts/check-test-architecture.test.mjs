import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import {
  checkTestArchitecture,
  ownsHarness,
  rawWrites,
} from './check-test-architecture.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const integration = 'apps/api/tests/integration';

// A copy of the tree the check reads, so each case can add one violation.
function sandbox(change) {
  const copy = mkdtempSync(join(tmpdir(), 'test-architecture-'));
  for (const path of [
    'docs/engineering',
    'packages/database/schema',
    integration,
  ]) {
    cpSync(join(root, path), join(copy, path), { recursive: true });
  }
  writeFileSync(join(copy, 'package.json'), '{"name":"sandbox"}');
  try {
    change(copy);
    return checkTestArchitecture(copy);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

function inventory(copy, edit) {
  const path = join(copy, 'docs/engineering/test-inventory.json');
  const parsed = JSON.parse(readFileSync(path, 'utf8'));
  edit(parsed);
  writeFileSync(path, JSON.stringify(parsed));
}

function suite(copy, name, source) {
  writeFileSync(join(copy, integration, name), source);
  inventory(copy, (parsed) => {
    parsed.apiSuites.push({
      path: `${integration}/${name}`,
      layer: 'business_workflow',
    });
  });
}

test('the repository satisfies the test architecture', () => {
  assert.deepEqual(checkTestArchitecture(root), []);
});

test('counts raw business writes across lines', () => {
  assert.equal(
    rawWrites(
      `INSERT INTO a VALUES (1);\nUPDATE b\n  SET x = 1;\nDELETE FROM c;`,
    ),
    3,
  );
  assert.equal(rawWrites(`SELECT * FROM a WHERE updated_at > now()`), 0);
});

test('detects a suite-local reset or identity provider', () => {
  assert.ok(ownsHarness('function resetDatabase(): void {}'));
  assert.ok(ownsHarness('await generateKeyPair("RS256")'));
  assert.ok(ownsHarness("psql(admin, 'CREATE DATABASE ' + name);"));
  assert.ok(
    !ownsHarness(
      "import { startDisposableApi } from './support/disposable-api.js';",
    ),
  );
});

test('a new suite may not create state with raw writes', () => {
  const errors = sandbox((copy) =>
    suite(
      copy,
      'new-flow.test.ts',
      "psql(`INSERT INTO classes VALUES ('x')`);\n",
    ),
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0], /new-flow\.test\.ts: 1 raw business writes exceed 0/);
});

test('a new suite may not carry its own harness', () => {
  const errors = sandbox((copy) =>
    suite(copy, 'own-harness.test.ts', 'function resetDatabase() {}\n'),
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0], /use support\/disposable-api\.ts/);
});

test('an unclassified suite fails', () => {
  const errors = sandbox((copy) =>
    writeFileSync(join(copy, integration, 'loose.test.ts'), '\n'),
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0], /loose\.test\.ts: classify it/);
});

test('an unclassified scenario fails', () => {
  const errors = sandbox((copy) =>
    writeFileSync(
      join(copy, 'packages/database/schema/scenarios/zz_new.sql'),
      'SELECT 1;\n',
    ),
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0], /zz_new\.sql: classify it/);
});

test('no new business workflow may be written as a SQL scenario', () => {
  const errors = sandbox((copy) => {
    writeFileSync(
      join(copy, 'packages/database/schema/scenarios/zz_flow.sql'),
      'SELECT 1;\n',
    );
    inventory(copy, (parsed) => {
      parsed.scenarios.push({
        path: 'packages/database/schema/scenarios/zz_flow.sql',
        layer: 'business_workflow',
      });
    });
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /business workflows run through the API and SDK/);
});

test('a parallel data-access layer is refused', () => {
  const errors = sandbox((copy) =>
    writeFileSync(
      join(copy, 'package.json'),
      JSON.stringify({ dependencies: { 'drizzle-orm': '1.0.0' } }),
    ),
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0], /drizzle-orm adds a parallel data-access layer/);
});

test('product code may not branch on a test environment', () => {
  const errors = sandbox((copy) => {
    mkdirSync(join(copy, 'apps/api/src'), { recursive: true });
    writeFileSync(
      join(copy, 'apps/api/src/leak.ts'),
      "export const seeded = process.env.NODE_ENV === 'test';\n",
    );
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /must not branch on a test environment/);
});
