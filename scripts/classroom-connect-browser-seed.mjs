import { execFileSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const databaseUrl = process.argv[2];
  if (!databaseUrl) {
    process.stderr.write(
      'Usage: classroom-connect-browser-seed.mjs <database-url>\n',
    );
    process.exit(1);
  }
  seedClassroomConnectBrowser(databaseUrl);
}
