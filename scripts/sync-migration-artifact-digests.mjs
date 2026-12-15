import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const migrationDir = resolve(root, 'packages/database/schema/migrations');
const manifestPath = resolve(migrationDir, 'manifest.json');
const digest = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
let changed = 0;

for (const migration of manifest.migrations) {
  const artifact = resolve(migrationDir, migration.artifact);
  const actual = digest(artifact);
  if (actual !== migration.schemaSha256) {
    migration.schemaSha256 = actual;
    changed += 1;
  }
}

if (changed === 0) {
  process.exit(0);
}

writeFileSync(`${manifestPath}`, `${JSON.stringify(manifest, null, 2)}\n`);
throw new Error(
  `Updated ${changed} schemaSha256 pin(s) in manifest.json; run status:repo and update frozen wrapper predecessor checks for affected successors.`,
);