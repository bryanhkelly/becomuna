import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

interface Operation {
  operationId: string;
  security?: Record<string, unknown>[];
}

const contract = JSON.parse(
  readFileSync(
    new URL(
      '../../../packages/contracts/openapi/openapi.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as {
  security?: Record<string, unknown>[];
  paths: Record<string, Record<string, Operation>>;
};
const methods = ['get', 'post', 'put', 'patch', 'delete'] as const;

void test('no signed-in operation answers a caller without a session', async () => {
  const app = await createApp(
    loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'fatal' }),
    // Every operation is called within one minute from one address.
    { requestLimits: { session: 10_000, address: 10_000 } },
  );
  const unexpected: string[] = [];
  let checked = 0;
  try {
    for (const [path, operations] of Object.entries(contract.paths)) {
      for (const method of methods) {
        const operation = operations[method];
        if (!operation) continue;
        const security = operation.security ?? contract.security ?? [];
        if (!security.some((scheme) => 'bearerAuth' in scheme)) continue;
        checked += 1;
        const response = await app.inject({
          method: method.toUpperCase() as 'GET',
          url: path.replaceAll(
            /\{[^}]+\}/g,
            'f1000000-0000-4000-8000-000000000001',
          ),
          ...(method === 'get' ? {} : { payload: {} }),
        });
        // A request can be refused for its shape before its session is read.
        if (![400, 401, 422].includes(response.statusCode))
          unexpected.push(`${operation.operationId} ${response.statusCode}`);
      }
    }
  } finally {
    await app.close();
  }
  assert.deepEqual(unexpected, []);
  assert.ok(checked > 800, `Only ${checked} operations were checked.`);
});
