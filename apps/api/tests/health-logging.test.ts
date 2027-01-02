import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

void test('health checks are not logged, other requests are', async () => {
  const lines: string[] = [];
  const app = await createApp(
    loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'info' }),
    {
      database: {
        run: () => Promise.reject(new Error('unused')),
        readiness: () => Promise.resolve({ ok: true }),
        close: () => Promise.resolve(),
      },
      logStream: { write: (line) => void lines.push(line) },
    },
  );
  try {
    await app.inject('/api/v1/health/live');
    await app.inject('/api/v1/health/ready');
    await app.inject({
      url: '/elsewhere',
      headers: { 'x-forwarded-for': '203.0.113.7, 10.0.0.1' },
    });
  } finally {
    await app.close();
  }
  const requests = lines.filter((line) => line.includes('incoming request'));
  assert.equal(requests.length, 1);
  assert.match(requests[0] ?? '', /\/elsewhere.*"forwardedHops":2/);
  assert.doesNotMatch(lines.join(''), /"statusCode":200/);
});
