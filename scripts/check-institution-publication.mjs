import assert from 'node:assert/strict';
import process from 'node:process';
import { URL } from 'node:url';
import { createBecomunaClient } from '../packages/sdk/dist/index.js';

const [apiOrigin, hostname, expectedWebsiteId] = process.argv.slice(2);
assert.ok(
  apiOrigin && hostname && expectedWebsiteId,
  'Usage: node scripts/check-institution-publication.mjs API_ORIGIN HOSTNAME EXPECTED_WEBSITE_ID',
);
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
assert.ok(
  hostname.length <= 253 &&
    hostname.includes('.') &&
    hostname
      .split('.')
      .every((label) =>
        /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
      ),
  'Pass the exact public hostname, not a URL.',
);
assert.match(
  expectedWebsiteId,
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  'Pass the independently confirmed website UUID.',
);

const client = createBecomunaClient(origin.origin);
const readiness = await client.GET('/api/v1/health/ready', {
  signal: globalThis.AbortSignal.timeout(15_000),
});
assert.equal(readiness.response.status, 200, 'API is not ready.');
const publication = await client.GET('/api/v1/public/websites/{hostname}', {
  params: { path: { hostname } },
  signal: globalThis.AbortSignal.timeout(15_000),
  cache: 'no-store',
});
assert.equal(
  publication.response.status,
  200,
  'No accessible publication for the supplied hostname.',
);
const data = publication.data;
assert.ok(data, 'Publication data is missing.');
assert.equal(data.websiteId, expectedWebsiteId, 'Unexpected website identity.');
assert.ok(data.publicationId && data.revisionId, 'Missing publication identity.');
assert.ok(
  Number.isSafeInteger(data.revision) && data.revision > 0,
  'Missing valid publication revision.',
);
assert.ok(
  Number.isFinite(Date.parse(data.publishedAt)),
  'Invalid publication date.',
);
assert.ok(
  data.templateContract && data.brandTokens && data.content,
  'Missing publication content.',
);
process.stdout.write(
  JSON.stringify(
    {
      apiOrigin: origin.origin,
      hostname,
      websiteId: data.websiteId,
      publicationId: data.publicationId,
      revisionId: data.revisionId,
      revision: data.revision,
      publishedAt: data.publishedAt,
      status: 'publication_readback_verified',
    },
    null,
    2,
  ) + '\n',
);
