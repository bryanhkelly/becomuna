#!/usr/bin/env node
// Static checks of the migration process, before anything reaches a
// database. The runner and the compiler check order and checksums when they
// run; this catches the mistakes that only show up on someone else's
// machine: a wrapper guarding the wrong predecessor or stale checksums, a
// migration nobody allocated in the register, or a register whose next id
// disagrees with the manifest. Run by `npm run migrations:check`, by CI and by
// the pre-push hook.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const root = new URL('../', import.meta.url);
const migrationsDir = new URL('packages/database/schema/migrations/', root);
const registerPath = new URL(
  'docs/api/phases/PRIMARY-MIGRATION-SEQUENCE.md',
  root,
);

/** Wrappers before this one use an older guard format and are frozen. */
export const GUARD_FROM = 15;
/** The register names every migration from this id onward. */
export const REGISTER_FROM = 94;
/** From this id on, each migration has its own **Allocated…:** entry. */
export const ALLOCATION_ENTRY_FROM = 131;

const guardPattern =
  /WHERE version='([^']+)'\s+AND model_sha256='([0-9a-f]{64})'\s+AND schema_sha256='([0-9a-f]{64})'/;

/**
 * Returns the problems found. `read(name)` returns a wrapper's text and
 * `artifactDigest(path)` the sha256 of a forward artifact, or undefined when
 * the file is missing.
 */
export function checkMigrations({ manifest, register, read, artifactDigest }) {
  const problems = [];
  const migrations = manifest.migrations;
  migrations.forEach((migration, index) => {
    const id = index + 1;
    const match = /^(\d{4})-[a-z0-9-]+$/.exec(migration.version);
    if (!match || Number(match[1]) !== id) {
      problems.push(
        `${migration.version}: manifest position ${id} does not match its id`,
      );
      return;
    }
    if (id >= GUARD_FROM && migration.sql !== `${migration.version}.sql`) {
      problems.push(
        `${migration.version}: wrapper must be ${migration.version}.sql`,
      );
    }
    const digest = artifactDigest(migration.artifact);
    if (digest === undefined) {
      problems.push(
        `${migration.version}: artifact ${migration.artifact} is missing`,
      );
    } else if (digest !== migration.schemaSha256) {
      problems.push(
        `${migration.version}: schemaSha256 does not match ${migration.artifact}`,
      );
    }
    if (id >= GUARD_FROM) {
      const wrapper = read(migration.sql);
      const previous = migrations[index - 1];
      const guard = wrapper === undefined ? null : guardPattern.exec(wrapper);
      if (!guard) {
        problems.push(`${migration.version}: wrapper has no predecessor guard`);
      } else if (guard[1] !== previous.version) {
        problems.push(
          `${migration.version}: wrapper guards ${guard[1]}, but the previous manifest entry is ${previous.version}`,
        );
      } else if (
        guard[2] !== previous.modelSha256 ||
        guard[3] !== previous.schemaSha256
      ) {
        problems.push(
          `${migration.version}: wrapper guards ${previous.version} with checksums that differ from the manifest`,
        );
      }
      if (
        wrapper !== undefined &&
        !wrapper.includes(`WHERE version='${migration.version}'`)
      ) {
        problems.push(`${migration.version}: wrapper has no duplicate guard`);
      }
    }
    if (id >= ALLOCATION_ENTRY_FROM) {
      const entry = new RegExp(
        `^\\*\\*Allocated[^*]*:\\*\\* \`${migration.version}\``,
        'm',
      );
      if (!entry.test(register)) {
        problems.push(
          `${migration.version}: no **Allocated:** entry in PRIMARY-MIGRATION-SEQUENCE.md; claim the id there before registering the migration`,
        );
      }
    } else if (
      id >= REGISTER_FROM &&
      !register.includes(`\`${migration.version}\``)
    ) {
      problems.push(
        `${migration.version}: not named in PRIMARY-MIGRATION-SEQUENCE.md`,
      );
    }
  });
  const next = /\*\*Next manifest id:\*\* `(\d{4})`/.exec(register);
  const expected = String(migrations.length + 1).padStart(4, '0');
  if (!next) {
    problems.push('PRIMARY-MIGRATION-SEQUENCE.md has no **Next manifest id:**');
  } else if (next[1] !== expected) {
    problems.push(
      `PRIMARY-MIGRATION-SEQUENCE.md says the next manifest id is ${next[1]}; the manifest says ${expected}`,
    );
  }
  return problems;
}

function main() {
  const manifest = JSON.parse(
    readFileSync(new URL('manifest.json', migrationsDir), 'utf8'),
  );
  const register = readFileSync(registerPath, 'utf8');
  const problems = checkMigrations({
    manifest,
    register,
    read: (name) => {
      const path = new URL(name, migrationsDir);
      return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
    },
    artifactDigest: (relative) => {
      const path = new URL(relative, migrationsDir);
      return existsSync(path)
        ? createHash('sha256').update(readFileSync(path)).digest('hex')
        : undefined;
    },
  });
  if (problems.length) {
    for (const problem of problems) process.stderr.write(`ERROR ${problem}\n`);
    process.stderr.write(`Migration check: ${problems.length} problems.\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    `Migration check: ${manifest.migrations.length} migrations, wrappers, checksums and register agree.\n`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
