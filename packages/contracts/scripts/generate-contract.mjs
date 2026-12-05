import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { createApp } from '../../../apps/api/dist/app.js';
import { loadConfig } from '../../../apps/api/dist/config.js';

const outputPath = fileURLToPath(
  new URL('../openapi/openapi.json', import.meta.url),
);
const write = process.argv.includes('--write');
const check = process.argv.includes('--check');

if (write === check) {
  throw new Error('Specify exactly one of --write or --check.');
}

const app = await createApp(
  loadConfig({
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: '3000',
    LOG_LEVEL: 'fatal',
  }),
);
await app.ready();
const generated = `${JSON.stringify(app.swagger(), null, 2)}\n`;
await app.close();

if (write) {
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, generated, 'utf8');
  process.stdout.write(`Wrote ${outputPath}\n`);
} else {
  const committed = await readFile(outputPath, 'utf8');
  if (committed !== generated) {
    const scratch = await mkdtemp(join(tmpdir(), 'becomuna-openapi-'));
    try {
      const actual = join(scratch, 'openapi.json');
      await writeFile(actual, generated, 'utf8');
      const diff = spawnSync(
        'git',
        ['--no-pager', 'diff', '--no-index', '--', outputPath, actual],
        { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
      );
      if (diff.stdout) process.stderr.write(diff.stdout);
      if (diff.stderr) process.stderr.write(diff.stderr);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
    throw new Error(
      'OpenAPI drift detected. Run npm run contracts:generate and review the change.',
    );
  }
  process.stdout.write('OpenAPI contract is current.\n');
}
