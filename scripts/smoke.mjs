import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { createBecomunaClient } from '../packages/sdk/dist/index.js';

const port = 3417;
const child = spawn(process.execPath, ['apps/api/dist/index.js'], {
  env: {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(port),
    LOG_LEVEL: 'fatal',
    NODE_ENV: 'test',
  },
  stdio: ['ignore', 'inherit', 'inherit'],
});

try {
  let ready = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await globalThis.fetch(
        `http://127.0.0.1:${port}/api/v1/health/live`,
      );
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {
      // The child is still starting.
    }
    await delay(50);
  }
  assert.equal(ready, true, 'API did not become live.');

  const client = createBecomunaClient(`http://127.0.0.1:${port}`);
  const liveness = await client.GET('/api/v1/health/live');
  assert.equal(liveness.response.status, 200);
  assert.deepEqual(liveness.data, { status: 'ok' });

  const readiness = await client.GET('/api/v1/health/ready');
  assert.equal(readiness.response.status, 200);
  assert.deepEqual(readiness.data, {
    status: 'ready',
    dependencies: [],
  });
  process.stdout.write('API and generated SDK smoke passed.\n');
} finally {
  child.kill('SIGTERM');
  await new Promise((resolve) => child.once('exit', resolve));
}
