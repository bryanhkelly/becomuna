import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
    console.error(
      `${migration.version}: ${migration.schemaSha256} -> ${actual}`,
    );
    migration.schemaSha256 = actual;
    changed += 1;
  }
}

if (changed === 0) {
  console.log('Migration manifest artifact digests already match forward files.');
  process.exit(0);
}

writeFileSync(`${manifestPath}`, `${JSON.stringify(manifest, null, 2)}\n`);
console.error(
  `Updated ${changed} schemaSha256 pin(s) in manifest.json; run status:repo and update frozen wrapper predecessor checks for affected successors.`,
);
process.exit(1);