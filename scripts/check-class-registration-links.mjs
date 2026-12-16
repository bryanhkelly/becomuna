import assert from 'node:assert/strict';
import process from 'node:process';
import { URL } from 'node:url';
import { createBecomunaClient } from '../packages/sdk/dist/index.js';

// Expected IDs must come independently from approved class records, never
// from the public resolver being tested. No credentials or mutations.
const [apiOrigin, ...pairs] = process.argv.slice(2);
assert.ok(
  apiOrigin && pairs.length > 0 && pairs.length % 2 === 0,
  'Usage: node scripts/check-class-registration-links.mjs API_ORIGIN CODE EXPECTED_CLASS_ID [CODE EXPECTED_CLASS_ID ...]',
);
assert.ok(pairs.length <= 200, 'Check at most 100 links per run.');
const origin = new URL(apiOrigin);
assert.ok(
  ['http:', 'https:'].includes(origin.protocol) &&
    !origin.username &&
    !origin.password &&
    origin.pathname === '/' &&
    !origin.search &&
    !origin.hash,
  'Pass an API origin without credentials, path, query or fragment.',
);
assert.ok(
  origin.protocol === 'https:' ||
    ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname),
  'Use HTTPS except for local disposable environments.',
);
const expected = new Map();
for (let i = 0; i < pairs.length; i += 2) {
  const code = pairs[i];
  const classId = pairs[i + 1];
  assert.match(code, /^[A-Za-z0-9_-]{6,80}$/);
  assert.match(
    classId,
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  );
  assert.ok(!expected.has(code), 'Duplicate link code.');
  expected.set(code, classId);
}
const client = createBecomunaClient(origin.origin);
const links = [];
for (const [code, classId] of expected) {
  const result = await client.GET('/api/v1/go/{code}/destination', {
    params: { path: { code } },
    signal: globalThis.AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  assert.equal(result.response.status, 200, 'Unavailable link: ' + code);
  assert.ok(result.data, 'Missing destination: ' + code);
  assert.equal(result.data.kind, 'class', 'Not a class link: ' + code);
  assert.equal(result.data.classId, classId, 'Wrong class: ' + code);
  assert.equal(result.data.websiteId, null);
  assert.equal(result.data.siteId, null);
  assert.equal(result.data.destination, null);
  links.push({ code, classId });
}
process.stdout.write(
  JSON.stringify(
    { apiOrigin: origin.origin, status: 'class_link_readback_verified', links },
    null,
    2,
  ) + '\n',
);
