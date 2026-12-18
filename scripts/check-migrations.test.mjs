import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALLOCATION_ENTRY_FROM, checkMigrations } from './check-migrations.mjs';

const hex = (n) => String(n).padStart(64, '0');

/** A consistent chain of `count` migrations, with a register and wrappers. */
function chain(count) {
  const migrations = [];
  const wrappers = new Map();
  const digests = new Map();
  for (let id = 1; id <= count; id += 1) {
    const version = `${String(id).padStart(4, '0')}-step-${id}`;
    const artifact = `../forward/${version}.sql`;
    migrations.push({
      version,
      sql: `${version}.sql`,
      artifact,
      modelSha256: hex(id),
      schemaSha256: hex(id + 1000),
    });
    digests.set(artifact, hex(id + 1000));
    const previous = migrations[id - 2];
    wrappers.set(
      `${version}.sql`,
      previous
        ? `WHERE version='${previous.version}'
      AND model_sha256='${previous.modelSha256}'
      AND schema_sha256='${previous.schemaSha256}'
    SELECT 1 FROM public.becomuna_migration_history WHERE version='${version}'`
        : '',
    );
  }
  const register = [
    ...migrations.map((m) => `**Allocated:** \`${m.version}\` (owner).`),
    `**Next manifest id:** \`${String(count + 1).padStart(4, '0')}\`.`,
  ].join('\n\n');
  return {
    manifest: { migrations },
    register,
    read: (name) => wrappers.get(name),
    artifactDigest: (path) => digests.get(path),
    wrappers,
  };
}

const size = ALLOCATION_ENTRY_FROM + 2;

void test('a consistent chain passes', () => {
  assert.deepEqual(checkMigrations(chain(size)), []);
});

void test('a wrapper guarding a stale predecessor checksum fails', () => {
  const input = chain(size);
  const last = input.manifest.migrations.at(-1);
  input.wrappers.set(
    last.sql,
    input.wrappers
      .get(last.sql)
      .replace(/model_sha256='0+\d+'/, `model_sha256='${hex(9)}'`),
  );
  assert.match(
    checkMigrations(input).join('\n'),
    /checksums that differ from the manifest/,
  );
});

void test('a wrapper guarding an older migration than its predecessor fails', () => {
  const input = chain(size);
  const migrations = input.manifest.migrations;
  const last = migrations.at(-1);
  const older = migrations.at(-3);
  input.wrappers.set(
    last.sql,
    `WHERE version='${older.version}' AND model_sha256='${older.modelSha256}' AND schema_sha256='${older.schemaSha256}' WHERE version='${last.version}'`,
  );
  assert.match(
    checkMigrations(input).join('\n'),
    /but the previous manifest entry/,
  );
});

void test('a gap in ids fails', () => {
  const input = chain(size);
  input.manifest.migrations.pop();
  input.manifest.migrations.push({
    ...input.manifest.migrations.at(-1),
    version: `${String(size + 1).padStart(4, '0')}-skipped`,
  });
  assert.match(checkMigrations(input).join('\n'), /does not match its id/);
});

void test('a migration without an allocation entry fails', () => {
  const input = chain(size);
  const last = input.manifest.migrations.at(-1);
  input.register = input.register.replace(
    `**Allocated:** \`${last.version}\``,
    '',
  );
  assert.match(checkMigrations(input).join('\n'), /claim the id there/);
});

void test('a register whose next id disagrees with the manifest fails', () => {
  const input = chain(size);
  input.register = input.register.replace(
    /Next manifest id:\*\* `\d+`/,
    'Next manifest id:** `0001`',
  );
  assert.match(checkMigrations(input).join('\n'), /the manifest says/);
});

void test('an artifact that changed after registration fails', () => {
  const input = chain(size);
  const last = input.manifest.migrations.at(-1);
  input.artifactDigest = (path) => (path === last.artifact ? hex(1) : hex(0));
  assert.match(
    checkMigrations(input).join('\n'),
    /schemaSha256 does not match/,
  );
});
