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
const forward = fileURLToPath(
  new URL(
    '../packages/database/schema/migrations/0002-api-foundation.sql',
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
const modelDigest = digest(model);
const schemaDigest = digest(schema);
const baselineModel =
  'e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8';
const baselineSchema =
  '3b222904f400509731b68871c8216ae5675b4dd6a2068553c1ca4623e5b30192';

const runPsql = (args) => {
  const result = spawnSync('psql', args, { stdio: 'inherit' });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
};

runPsql([databaseUrl, '-v', 'ON_ERROR_STOP=1', '-f', migration]);

const query = (sql) => {
  const result = spawnSync(
    'psql',
    [databaseUrl, '-v', 'ON_ERROR_STOP=1', '-X', '-At', '-c', sql],
    { encoding: 'utf8' },
  );
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.stderr.write(result.stderr ?? '');
    process.exit(result.status ?? 1);
  }
  return result.stdout.trim();
};

const baseline = query(
  `SELECT version, model_sha256, schema_sha256 FROM becomuna_migration_history WHERE version = '0001-v047';`,
);
const expectedBaseline = `0001-v047|${baselineModel}|${baselineSchema}`;
if (baseline !== expectedBaseline) {
  throw new Error(
    `Baseline ledger mismatch: expected ${expectedBaseline}, received ${baseline}`,
  );
}

runPsql([
  databaseUrl,
  '-v',
  'ON_ERROR_STOP=1',
  '-v',
  `model_sha256=${modelDigest}`,
  '-v',
  `schema_sha256=${schemaDigest}`,
  '-f',
  forward,
]);

const foundation = query(
  `SELECT version, model_sha256, schema_sha256 FROM becomuna_migration_history WHERE version = '0002-api-foundation';`,
);
const expectedFoundation = `0002-api-foundation|${modelDigest}|${schemaDigest}`;
if (foundation !== expectedFoundation) {
  throw new Error(
    `Foundation ledger mismatch: expected ${expectedFoundation}, received ${foundation}`,
  );
}

process.stdout.write(
  `migration history verified baseline ${baselineSchema.slice(0, 12)} and foundation ${schemaDigest.slice(0, 12)}\n`,
);
