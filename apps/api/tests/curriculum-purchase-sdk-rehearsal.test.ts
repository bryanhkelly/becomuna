import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { emptyDatabase } from '../src/foundation/database.js';
import { registerCurriculumPurchaseReadbackRoutes } from '../src/modules/commerce/curriculum-routes.js';

const collection =
  '/api/v1/organizations/{organizationId}/curriculum-purchases';
const detail = collection + '/{orderId}';

void test('unallocated purchase readback generates SDK types without activating canonical routes', async () => {
  const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'fatal' });
  const baseline = await createApp(config);
  try {
    await baseline.ready();
    const paths = baseline.swagger().paths;
    assert.ok(paths?.[collection]?.post);
    assert.equal(paths?.[collection]?.get, undefined);
    assert.equal(paths?.[detail]?.get, undefined);
  } finally {
    await baseline.close();
  }

  const scratch = await mkdtemp(join(tmpdir(), 'becomuna-readback-sdk-'));
  const database = emptyDatabase();
  const app = await createApp(config, { database });
  try {
    // Test composition only. The production application remains unchanged.
    registerCurriculumPurchaseReadbackRoutes(app, database);
    await app.ready();
    const contract = app.swagger();
    const paths = contract.paths;
    assert.equal(
      paths?.[collection]?.get?.operationId,
      'listCurriculumPurchases',
    );
    assert.equal(paths?.[detail]?.get?.operationId, 'getCurriculumPurchase');
    assert.ok(paths?.[collection]?.post);
    const openapi = join(scratch, 'openapi.json');
    const generated = join(scratch, 'schema.ts');
    const consumer = join(scratch, 'consumer.ts');
    await writeFile(openapi, JSON.stringify(contract, null, 2) + '\n');
    // Use the same generator and TypeScript installation as canonical SDK CI.
    execFileSync(
      process.execPath,
      [
        fileURLToPath(
          new URL(
            '../../../node_modules/openapi-typescript/bin/cli.js',
            import.meta.url,
          ),
        ),
        openapi,
        '-o',
        generated,
      ],
      { stdio: 'pipe' },
    );
    await writeFile(
      consumer,
      `import type { paths } from './schema.js';
type List = paths['${collection}']['get'];
type Detail = paths['${detail}']['get'];
type Row = Detail['responses'][200]['content']['application/json'];
type Page = List['responses'][200]['content']['application/json'];
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends
  (<T>() => T extends B ? 1 : 2) ? true : false;
type Assert<T extends true> = T;
type Money = Assert<Equal<Row['unitAmount'], string>>;
type Gross = Assert<Equal<Row['grossAllocated'], string | null>>;
type Refund = Assert<Equal<Row['refunded'], string | null>>;
type Net = Assert<Equal<Row['netAllocated'], string | null>>;
type Outstanding = Assert<Equal<Row['invoiceOutstanding'], string | null>>;
type Invoice = Assert<Equal<Row['invoiceId'], string | null>>;
type License = Assert<Equal<Row['licenseId'], string | null>>;
type Ready = Assert<Equal<Row['paymentReady'], boolean>>;
type Effective = Assert<Equal<Row['licenseEffective'], boolean>>;
type Collection = Assert<Equal<Page['items'][number], Row>>;
type Cursor = Assert<Equal<Page['nextCursor'], string | null>>;
type DetailId = Assert<Equal<Detail['parameters']['path']['orderId'], string>>;
type Organization = Assert<Equal<List['parameters']['path']['organizationId'], string>>;
`,
    );
    execFileSync(
      process.execPath,
      [
        fileURLToPath(
          new URL('../../../node_modules/typescript/bin/tsc', import.meta.url),
        ),
        '--noEmit',
        '--strict',
        '--skipLibCheck',
        '--target',
        'es2022',
        '--module',
        'nodenext',
        '--moduleResolution',
        'nodenext',
        consumer,
      ],
      { stdio: 'pipe' },
    );
  } finally {
    await app.close();
    await rm(scratch, { recursive: true, force: true });
  }
});
