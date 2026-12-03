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

const artifact = (name) =>
  fileURLToPath(
    new URL(`../packages/database/schema/migrations/${name}`, import.meta.url),
  );
const digest = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');

const baselineModel =
  'e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8';
const baselineSchema =
  '3b222904f400509731b68871c8216ae5675b4dd6a2068553c1ca4623e5b30192';
const historicalSchema = fileURLToPath(
  new URL(
    '../packages/database/schema/migrations/0001-v047-schema.sql',
    import.meta.url,
  ),
);
const foundationSql = fileURLToPath(
  new URL('../packages/database/schema/api_foundation.sql', import.meta.url),
);
const model = fileURLToPath(
  new URL('../packages/database/model/logical-model.json', import.meta.url),
);
const historicalSchemaDigest = digest(historicalSchema);
const foundationDigest = digest(foundationSql);
const modelDigest = digest(model);

if (
  historicalSchemaDigest !== baselineSchema ||
  modelDigest !== baselineModel
) {
  throw new Error(
    'Historical baseline artifact checksum does not match 0001-v047. Refusing to migrate.',
  );
}

const peerDatabase = databaseUrl.startsWith('postgresql:///')
  ? databaseUrl.slice('postgresql:///'.length).split('?')[0]
  : '';
const psqlCommand = (args) =>
  peerDatabase
    ? ['sudo', ['-u', 'postgres', 'psql', '-d', peerDatabase, ...args]]
    : ['psql', [databaseUrl, ...args]];

const query = (sql) => {
  const [command, args] = psqlCommand([
    '-v',
    'ON_ERROR_STOP=1',
    '-X',
    '-At',
    '-c',
    sql,
  ]);
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.stderr.write(result.stderr ?? '');
    process.exit(result.status ?? 1);
  }
  return result.stdout.trim();
};

const runFile = (path, variables = {}) => {
  const args = ['-v', 'ON_ERROR_STOP=1'];
  for (const [key, value] of Object.entries(variables)) {
    args.push('-v', `${key}=${value}`);
  }
  args.push('-f', path);
  const [command, commandArgs] = psqlCommand(args);
  const result = spawnSync(command, commandArgs, { stdio: 'inherit' });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
};

const recorded = (version) => {
  const history = query(
    `SELECT to_regclass('public.becomuna_migration_history') IS NOT NULL`,
  );
  if (history !== 't') {
    return '';
  }
  return query(
    `SELECT version || '|' || model_sha256 || '|' || schema_sha256
     FROM public.becomuna_migration_history WHERE version = '${version}'`,
  );
};

const baseline = recorded('0001-v047');
const expectedBaseline = `0001-v047|${baselineModel}|${baselineSchema}`;
if (baseline && baseline !== expectedBaseline) {
  throw new Error(
    `0001-v047 checksum mismatch before execution: expected ${expectedBaseline}, received ${baseline}`,
  );
}
if (!baseline) {
  runFile(artifact('0001-initial.sql'));
  const applied = recorded('0001-v047');
  if (applied !== expectedBaseline) {
    throw new Error(
      `0001-v047 was not recorded from the historical artifact: ${applied}`,
    );
  }
  process.stdout.write(
    'applied 0001-v047 from the historical schema artifact\n',
  );
} else {
  process.stdout.write(
    'skipped 0001-v047; recorded checksum matches the historical artifact\n',
  );
}

const foundation = recorded('0002-api-foundation');
const expectedFoundation = `0002-api-foundation|${modelDigest}|${foundationDigest}`;
if (foundation && foundation !== expectedFoundation) {
  throw new Error(
    `0002-api-foundation checksum mismatch before execution: expected ${expectedFoundation}, received ${foundation}`,
  );
}
if (!foundation) {
  runFile(artifact('0002-api-foundation.sql'), {
    model_sha256: modelDigest,
    schema_sha256: foundationDigest,
  });
  const applied = recorded('0002-api-foundation');
  if (applied !== expectedFoundation) {
    throw new Error(
      `0002-api-foundation ledger does not match the executed artifact: ${applied}`,
    );
  }
  process.stdout.write(
    'applied 0002-api-foundation and recorded its artifact checksum\n',
  );
} else {
  process.stdout.write(
    'skipped 0002-api-foundation; recorded checksum matches the forward artifact\n',
  );
}

const programsSql = fileURLToPath(
  new URL(
    '../packages/database/schema/programs_enrollment.sql',
    import.meta.url,
  ),
);
const programsDigest = digest(programsSql);
const programs = recorded('0003-programs-enrollment');
const expectedPrograms = `0003-programs-enrollment|${modelDigest}|${programsDigest}`;
if (programs && programs !== expectedPrograms) {
  throw new Error(
    `0003-programs-enrollment checksum mismatch before execution: expected ${expectedPrograms}, received ${programs}`,
  );
}
if (!programs) {
  runFile(artifact('0003-programs-enrollment.sql'), {
    model_sha256: modelDigest,
    schema_sha256: programsDigest,
  });
  const applied = recorded('0003-programs-enrollment');
  if (applied !== expectedPrograms) {
    throw new Error(
      `0003-programs-enrollment ledger does not match the executed artifact: ${applied}`,
    );
  }
  process.stdout.write(
    'applied 0003-programs-enrollment and recorded its artifact checksum\n',
  );
} else {
  process.stdout.write(
    'skipped 0003-programs-enrollment; recorded checksum matches the forward artifact\n',
  );
}
