import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const schema = resolve(root, 'packages/database/schema');
const migrationDir = resolve(schema, 'migrations');
const forwardDir = resolve(schema, 'forward');
const manifest = JSON.parse(
  readFileSync(resolve(migrationDir, 'manifest.json'), 'utf8'),
).migrations;
const digest = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');

const known = new Set();
const versions = new Set();
let last = 0;
for (const migration of manifest) {
  const match = /^(\d{4})-[a-z0-9-]+$/.exec(migration.version);
  if (!match || Number(match[1]) !== last + 1) {
    throw new Error(`Invalid migration sequence: ${migration.version}`);
  }
  if (versions.has(migration.version)) {
    throw new Error(`Duplicate migration: ${migration.version}`);
  }
  versions.add(migration.version);
  last = Number(match[1]);
  const wrapper = resolve(migrationDir, migration.sql);
  const artifact = resolve(migrationDir, migration.artifact);
  if (
    dirname(wrapper) !== migrationDir ||
    ![migrationDir, forwardDir].includes(dirname(artifact))
  ) {
    throw new Error(`Invalid migration file path: ${migration.version}`);
  }
  readFileSync(wrapper);
  if (digest(artifact) !== migration.schemaSha256) {
    throw new Error(
      `Migration artifact checksum mismatch: ${migration.version}`,
    );
  }
  known.add(wrapper);
  known.add(artifact);
}
for (const directory of [migrationDir, forwardDir]) {
  for (const name of readdirSync(directory)) {
    if (name.endsWith('.sql') && !known.has(resolve(directory, name))) {
      throw new Error(`Unregistered canonical migration file: ${name}`);
    }
  }
}
if (
  manifest.at(-1)?.modelSha256 !==
  digest(resolve(root, 'packages/database/model/logical-model.json'))
) {
  throw new Error(
    'The latest migration does not pin the current logical model.',
  );
}

const contract = JSON.parse(
  readFileSync(
    resolve(root, 'packages/contracts/openapi/openapi.json'),
    'utf8',
  ),
);
const operations = Object.values(contract.paths ?? {})
  .flatMap((path) => Object.values(path))
  .filter((operation) => operation?.operationId)
  .map((operation) => operation.operationId);
if (!operations.length || new Set(operations).size !== operations.length) {
  throw new Error('Missing or duplicate OpenAPI operation identifiers.');
}
const sqlCount = (directory) =>
  readdirSync(resolve(schema, directory)).filter((name) =>
    name.endsWith('.sql'),
  ).length;

process.stdout.write(
  JSON.stringify(
    {
      migrations: manifest.length,
      lastMigration: manifest.at(-1).version,
      nextMigrationCandidate: String(last + 1).padStart(4, '0'),
      openapiOperations: operations.length,
      databaseScenarioFiles: sqlCount('scenarios'),
      note: 'Repository inventory only; coordinate migration allocation and independently verify CI and environment ledgers.',
    },
    null,
    2,
  ) + '\n',
);
