import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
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
    // Candidate-branch diagnostics only: emit the actual generated changes,
    // restore the checkout, then retain the existing failing drift gate.
    const sdkPath = fileURLToPath(
      new URL('../../sdk/src/generated/schema.ts', import.meta.url),
    );
    const cliPath = fileURLToPath(
      new URL(
        '../../../node_modules/openapi-typescript/bin/cli.js',
        import.meta.url,
      ),
    );
    const sdkBefore = await readFile(sdkPath, 'utf8');
    try {
      await writeFile(outputPath, generated, 'utf8');
      const sdk = spawnSync(
        process.execPath,
        [cliPath, outputPath, '-o', sdkPath],
        { stdio: 'inherit' },
      );
      if (sdk.error) throw sdk.error;
      if (sdk.status !== 0) throw new Error('SDK generator failed.');
      const diff = spawnSync(
        'git',
        ['diff', '--no-color', '--', outputPath, sdkPath],
        { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
      );
      if (diff.error) throw diff.error;
      if (diff.status !== 0) throw new Error('Generated diff failed.');
      process.stdout.write(diff.stdout);
    } finally {
      await writeFile(outputPath, committed, 'utf8');
      await writeFile(sdkPath, sdkBefore, 'utf8');
    }
    throw new Error(
      'OpenAPI drift detected. Run npm run contracts:generate and review the change.',
    );
  }
  process.stdout.write('OpenAPI contract is current.\n');
}
