import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import {
  clientRefusal,
  protectionHeaders,
} from '../src/foundation/http-protection.js';

void test('server refusals keep their status and name a stable code', () => {
  assert.equal(clientRefusal(413)?.code, 'payload_too_large');
  assert.equal(clientRefusal(415)?.code, 'unsupported_media_type');
  assert.deepEqual(clientRefusal(400), {
    status: 400,
    code: 'invalid_request',
    message: 'The request could not be read.',
  });
  assert.equal(clientRefusal(500), undefined);
  assert.equal(clientRefusal(undefined), undefined);
});

void test('the web app is sent the protections its pages rely on', () => {
  const web = readFileSync(
    new URL('../../web/public/_headers', import.meta.url),
    'utf8',
  );
  for (const name of Object.keys(protectionHeaders)) {
    assert.match(web, new RegExp(`^  ${name}: \\S`, 'im'), name);
  }
  // Only the app's own script files run: nothing inline, evaluated or remote.
  assert.match(web, /script-src 'self'(?:;|$)/m);
});

void test('the API protects every answer and names what it refused', async () => {
  const app = await createApp(
    loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'fatal' }),
  );
  try {
    const refused = async (contentType: string, payload: string) => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/sessions',
        headers: { 'content-type': contentType },
        payload,
      });
      const { code } = response.json<{ code: string }>();
      return { headers: response.headers, seen: [response.statusCode, code] };
    };
    const type = await refused('text/csv', 'a,b');
    assert.deepEqual(type.seen, [415, 'unsupported_media_type']);
    assert.deepEqual((await refused('application/json', '{')).seen, [
      400,
      'invalid_request',
    ]);
    const large = JSON.stringify({ text: 'x'.repeat(2_000_000) });
    assert.deepEqual((await refused('application/json', large)).seen, [
      413,
      'payload_too_large',
    ]);
    const live = await app.inject({ url: '/api/v1/health/live' });
    for (const [name, value] of Object.entries(protectionHeaders)) {
      assert.equal(live.headers[name], value, name);
      assert.equal(type.headers[name], value, name);
    }
  } finally {
    await app.close();
  }
});
