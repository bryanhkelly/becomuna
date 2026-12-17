import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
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

const migrationsDir = new URL(
  '../packages/database/schema/migrations/',
  import.meta.url,
);
const digest = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const manifest = JSON.parse(
  readFileSync(new URL('manifest.json', migrationsDir), 'utf8'),
);

// Validate the whole source manifest before any migration can write. A
// reserved-but-absent number must never shift the execution order or allow a
// partial apply before an invalid later entry is discovered.
for (const [index, migration] of manifest.migrations.entries()) {
  const match = /^(\d{4})-[a-z0-9-]+$/.exec(migration.version);
  if (!match || Number(match[1]) !== index + 1) {
    throw new Error(`Invalid migration sequence: ${migration.version}`);
  }
  const artifactPath = fileURLToPath(
    new URL(migration.artifact, migrationsDir),
  );
  if (digest(artifactPath) !== migration.schemaSha256) {
    throw new Error(
      `${migration.version} artifact checksum does not match the frozen manifest. Refusing to migrate.`,
    );
  }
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

const publicTables = query(
  `SELECT count(*) FROM pg_class c
   JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind = 'r'`,
);
const historyPresent = query(
  `SELECT to_regclass('public.becomuna_migration_history') IS NOT NULL`,
);
if (historyPresent !== 't' && publicTables !== '0') {
  throw new Error(
    'Refusing to migrate a nonempty database that has no migration ledger.',
  );
}

const [lockCommand, lockArgs] = psqlCommand([
  '-v',
  'ON_ERROR_STOP=1',
  '-X',
  '-q',
]);
const lock = spawn(lockCommand, lockArgs, {
  stdio: ['pipe', 'pipe', 'inherit'],
});
const locked = new Promise((resolve, reject) => {
  let output = '';
  lock.stdout.on('data', (chunk) => {
    output += String(chunk);
    if (output.includes('LOCKED')) {
      resolve();
    }
  });
  lock.on('error', reject);
  lock.on('exit', (code) => {
    if (!output.includes('LOCKED')) {
      reject(
        new Error(`Migration lock closed before it was acquired (${code}).`),
      );
    }
  });
});
lock.stdin.write(`SELECT pg_advisory_lock(847300); SELECT 'LOCKED';\n`);
await locked;

try {
  // Refuse divergent histories before writing; applied ledger entries must
  // form an exact prefix of the current manifest, including both digests.
  if (
    query(
      `SELECT to_regclass('public.becomuna_migration_history') IS NOT NULL`,
    ) === 't'
  ) {
    const ledger = query(
      `SELECT version || '|' || model_sha256 || '|' || schema_sha256
       FROM public.becomuna_migration_history ORDER BY version`,
    );
    for (const [index, row] of (ledger ? ledger.split('\n') : []).entries()) {
      const expected = manifest.migrations[index];
      if (
        !expected ||
        row !==
          `${expected.version}|${expected.modelSha256}|${expected.schemaSha256}`
      ) {
        throw new Error(
          `Migration ledger checksum mismatch or unexpected version at row ${index + 1}; refusing to migrate.`,
        );
      }
    }
  }
  for (const migration of manifest.migrations) {
    const artifactPath = fileURLToPath(
      new URL(migration.artifact, migrationsDir),
    );
    const artifactDigest = digest(artifactPath);
    if (artifactDigest !== migration.schemaSha256) {
      throw new Error(
        `${migration.version} artifact checksum does not match the frozen manifest. Refusing to migrate.`,
      );
    }
    const expected = `${migration.version}|${migration.modelSha256}|${migration.schemaSha256}`;
    const current = recorded(migration.version);
    if (current && current !== expected) {
      throw new Error(
        `${migration.version} checksum mismatch before execution: expected ${expected}, received ${current}`,
      );
    }
    if (!current) {
      const variables = migration.recordChecksums
        ? {
            model_sha256: migration.modelSha256,
            schema_sha256: migration.schemaSha256,
          }
        : {};
      runFile(fileURLToPath(new URL(migration.sql, migrationsDir)), variables);
      const applied = recorded(migration.version);
      if (applied !== expected) {
        throw new Error(
          `${migration.version} ledger does not match the executed artifact: ${applied}`,
        );
      }
      process.stdout.write(`${migration.appliedMessage}\n`);
    } else {
      process.stdout.write(`${migration.skippedMessage}\n`);
    }
  }
} finally {
  lock.stdin.write(`SELECT pg_advisory_unlock(847300);\n\\q\n`);
  lock.stdin.end();
  await new Promise((resolve) => {
    lock.on('exit', resolve);
  });
}
