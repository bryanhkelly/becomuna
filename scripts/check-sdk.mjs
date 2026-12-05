import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const temporaryDirectory = await mkdtemp(join(tmpdir(), 'becomuna-sdk-'));
const generatedPath = join(temporaryDirectory, 'schema.ts');
const openapiPath = fileURLToPath(
  new URL('../packages/contracts/openapi/openapi.json', import.meta.url),
);
const committedPath = fileURLToPath(
  new URL('../packages/sdk/src/generated/schema.ts', import.meta.url),
);
const generatorPath = fileURLToPath(
  new URL('../node_modules/openapi-typescript/bin/cli.js', import.meta.url),
);

try {
  const generation = spawnSync(
    process.execPath,
    [generatorPath, openapiPath, '-o', generatedPath],
    { stdio: 'inherit' },
  );
  if (generation.error) {
    throw generation.error;
  }
  if (generation.status !== 0) {
    throw new Error(
      `SDK type generation failed with status ${generation.status}.`,
    );
  }

  const [committed, generated] = await Promise.all([
    readFile(committedPath, 'utf8'),
    readFile(generatedPath, 'utf8'),
  ]);
  if (committed !== generated) {
    const diff = spawnSync(
      'git',
      ['--no-pager', 'diff', '--no-index', '--', committedPath, generatedPath],
      { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
    );
    if (diff.stdout) process.stderr.write(diff.stdout);
    if (diff.stderr) process.stderr.write(diff.stderr);
    throw new Error(
      'SDK drift detected. Run npm run sdk:generate and review the change.',
    );
  }
  process.stdout.write('Generated SDK types are current.\n');
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
