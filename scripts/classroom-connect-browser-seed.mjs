import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

/**
 * Applies the Classroom Connect browser seed after the standard synthetic
 * browser layers. Keeps disposable browser data out of schema/fixtures.
 */
export function seedClassroomConnectBrowser(databaseUrl) {
  const sqlPath = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    'classroom-connect-browser-seed.sql',
  );
  execFileSync(
    'psql',
    ['-d', databaseUrl, '-v', 'ON_ERROR_STOP=1', '-X', '-f', sqlPath],
    { stdio: 'inherit' },
  );
}

if (import.meta.url === fileURLToPath(process.argv[1] ?? '')) {
  const databaseUrl = process.argv[2];
  if (!databaseUrl) {
    console.error('Usage: classroom-connect-browser-seed.mjs <database-url>');
    process.exit(1);
  }
  seedClassroomConnectBrowser(databaseUrl);
}