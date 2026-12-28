/**
 * Compares a database's migration ledger with the manifest. Read only: one
 * read-only transaction, no writes and no migration.
 *
 *   LEDGER_DATABASE_URL=postgresql://... npm run db:ledger
 */
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

/** Differences that mean the database and the code disagree. */
export function ledgerReport(migrations, ledger) {
  const applied = new Map(ledger.map((row) => [row.version, row.sha256]));
  const known = new Set(migrations.map(({ version }) => version));
  const last = migrations.findLastIndex(({ version }) => applied.has(version));
  const problems = [];
  const awaiting = [];
  for (const [index, migration] of migrations.entries()) {
    const checksum = applied.get(migration.version);
    if (checksum === undefined) {
      if (index < last) problems.push(`${migration.version}: skipped`);
      else awaiting.push(migration.version);
    } else if (checksum !== migration.schemaSha256) {
      problems.push(`${migration.version}: applied from a different file`);
    }
  }
  for (const version of applied.keys())
    if (!known.has(version)) problems.push(`${version}: not in this manifest`);
  return { applied: applied.size, awaiting, problems };
}

/** Host and database only, never the login or password. */
export function targetIdentity(databaseUrl) {
  const { hostname, port, pathname } = new URL(databaseUrl);
  return `${hostname}${port ? ':' + port : ''}${pathname}`;
}

function main() {
  const databaseUrl = process.env.LEDGER_DATABASE_URL;
  if (!databaseUrl) throw new Error('LEDGER_DATABASE_URL is required.');
  const { hostname, port, pathname, username, password, searchParams } =
    new URL(databaseUrl);
  // Passed in the environment: arguments are visible to other processes.
  const result = spawnSync(
    'psql',
    [
      ...['-v', 'ON_ERROR_STOP=1', '-X', '-q', '-At', '-F', ' ', '-c'],
      'SELECT version, schema_sha256 FROM public.becomuna_migration_history',
    ],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        LEDGER_DATABASE_URL: '',
        PGHOST: hostname,
        PGPORT: port || '5432',
        PGDATABASE: decodeURIComponent(pathname.slice(1)),
        PGUSER: decodeURIComponent(username),
        PGPASSWORD: decodeURIComponent(password),
        PGSSLMODE: searchParams.get('sslmode') ?? 'prefer',
        PGCONNECT_TIMEOUT: '10',
        PGOPTIONS: '-c default_transaction_read_only=on',
      },
    },
  );
  if (result.error) throw result.error;
  process.stdout.write(
    `${targetIdentity(databaseUrl)} at ${new Date().toISOString()}\n`,
  );
  if (result.status !== 0) {
    process.stderr.write('The migration ledger could not be read.\n');
    process.exitCode = 1;
    return;
  }
  const { migrations } = JSON.parse(
    readFileSync(
      new URL(
        '../packages/database/schema/migrations/manifest.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const report = ledgerReport(
    migrations,
    result.stdout
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [version, sha256] = line.split(' ');
        return { version, sha256 };
      }),
  );
  process.stdout.write(
    `${report.applied} of ${migrations.length} migrations applied.\n` +
      (report.awaiting.length
        ? `Not applied yet: ${report.awaiting.join(', ')}\n`
        : ''),
  );
  if (report.problems.length) {
    process.stderr.write(`Mismatch:\n  ${report.problems.join('\n  ')}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(
      'Versions and checksums match. This says nothing about data or access.\n',
    );
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main();
