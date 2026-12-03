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
    '../packages/database/schema/migrations/0001-v047-baseline.sql',
    import.meta.url,
  ),
);
const result = spawnSync(
  'psql',
  [databaseUrl, '-v', 'ON_ERROR_STOP=1', '-f', migration],
  { stdio: 'inherit' },
);

if (result.error) {
  throw result.error;
}
process.exitCode = result.status ?? 1;
