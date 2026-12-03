import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const databaseUrl = process.env['MIGRATION_DATABASE_URL'];
if (!databaseUrl) {
  throw new Error('MIGRATION_DATABASE_URL is required.');
}
if (process.env['BECOMUNA_ALLOW_DATABASE_MIGRATION'] !== '1') {
  throw new Error(
    'Set BECOMUNA_ALLOW_DATABASE_MIGRATION=1 only after verifying the target is an approved isolated database.',
  );
}

const migration = fileURLToPath(
  new URL(
    '../packages/database/schema/migrations/0001-initial.sql',
    import.meta.url,
  ),
);

const model = fileURLToPath(
  new URL('../packages/database/model/logical-model.json', import.meta.url),
);
const schema = fileURLToPath(
  new URL('../packages/database/schema/schema.sql', import.meta.url),
);
const digest = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const expectedModelDigest = digest(model);
const expectedSchemaDigest = digest(schema);

const result = spawnSync(
  'psql',
  [databaseUrl, '-v', 'ON_ERROR_STOP=1', '-f', migration],
  { stdio: 'inherit' },
);

if (result.error) {
  throw result.error;
}
if (result.status !== 0) {
  process.exitCode = result.status ?? 1;
} else {
  const verification = spawnSync(
    'psql',
    [
      databaseUrl,
      '-v',
      'ON_ERROR_STOP=1',
      '-X',
      '-At',
      '-c',
      `SELECT version, model_sha256, schema_sha256 FROM becomuna_migration_history WHERE version = '0001-initial';`,
    ],
    { encoding: 'utf8' },
  );
  if (verification.error) {
    throw verification.error;
  }
  if (verification.status !== 0) {
    process.stderr.write(verification.stderr);
    process.exitCode = verification.status ?? 1;
  } else {
    const expected = `0001-initial|${expectedModelDigest}|${expectedSchemaDigest}`;
    const actual = verification.stdout.trim();
    if (actual !== expected) {
      throw new Error(
        `Migration history mismatch: expected ${expected}, received ${actual}`,
      );
    }
    process.stdout.write(
      `migration history verified ${expectedModelDigest.slice(0, 12)}/${expectedSchemaDigest.slice(0, 12)}\n`,
    );
  }
}
