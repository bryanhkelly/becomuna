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
function reportPatch(label, before, after) {
  const result = spawnSync(
    'git',
    ['diff', '--no-index', '--no-color', '--unified=0', '--', before, after],
    { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
  );
  if (result.status !== 0 && result.status !== 1) {
    throw new Error('Could not compute generated artifact diff.');
  }
  for (const line of result.stdout.split('\n')) {
    if (line)
      process.stdout.write(`GENERATED_${label} ${JSON.stringify(line)}\n`);
  }
}

async function reportGeneratedDrift(generated) {
  const directory = await mkdtemp(join(tmpdir(), 'becomuna-contract-'));
  try {
    const generatedOpenapi = join(directory, 'openapi.json');
    const generatedSdk = join(directory, 'schema.ts');
    const sdkGenerator = fileURLToPath(
      new URL(
        '../../../node_modules/openapi-typescript/bin/cli.js',
        import.meta.url,
      ),
    );
    const sdk = fileURLToPath(
      new URL('../../sdk/src/generated/schema.ts', import.meta.url),
    );
    await writeFile(generatedOpenapi, generated, 'utf8');
    reportPatch('OPENAPI', outputPath, generatedOpenapi);
    const result = spawnSync(
      process.execPath,
      [sdkGenerator, generatedOpenapi, '-o', generatedSdk],
      { stdio: 'inherit' },
    );
    if (result.status !== 0) {
      throw new Error('Could not generate SDK for contract diff.');
    }
    reportPatch('SDK', sdk, generatedSdk);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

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
    await reportGeneratedDrift(generated);
    throw new Error(
      'OpenAPI drift detected. Run npm run contracts:generate and review the change.',
    );
  }
  process.stdout.write('OpenAPI contract is current.\n');
}
