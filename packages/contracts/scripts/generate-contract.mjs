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
    let offset = 0;
    while (
      offset < Math.min(committed.length, generated.length) &&
      committed[offset] === generated[offset]
    ) {
      offset++;
    }
    const from = Math.max(0, offset - 180);
    const to = offset + 800;
    process.stderr.write(
      `First drift at ${offset}\nCommitted: ${committed.slice(from, to)}\nGenerated: ${generated.slice(from, to)}\n`,
    );
    const paths = JSON.parse(generated).paths;
    const resourceOperations = Object.fromEntries(
      Object.entries(paths).filter(([path]) =>
        /external-resource-grants|\/grants(?:\/|$)|\/meeting-launch$/.test(path),
      ),
    );
    process.stderr.write(
      `RESOURCE_CONTRACT_DELTA ${JSON.stringify(resourceOperations)}\n`,
    );
    throw new Error(
      'OpenAPI drift detected. Run npm run contracts:generate and review the change.',
    );
  }
  process.stdout.write('OpenAPI contract is current.\n');
}
