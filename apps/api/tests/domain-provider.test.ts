import assert from 'node:assert/strict';
import test from 'node:test';
import { createCloudflareDomainProvider } from '../src/modules/launch/cloudflare-domains.js';
import { loadDomainProvider } from '../src/modules/launch/domain-configuration.js';

const config = { apiToken: 'synthetic-token', zoneId: 'a'.repeat(32) };
const hostname = 'school.example.test';
const reference = 'b'.repeat(32);
const receipt = {
  success: true,
  result: {
    id: reference,
    hostname,
    status: 'pending',
    ssl: { status: 'pending_validation' },
    ownership_verification: {
      name: '_cf-custom-hostname.' + hostname,
      type: 'txt',
      value: 'synthetic',
    },
  },
};

void test('domain provider configuration fails closed', () => {
  assert.equal(loadDomainProvider({}), undefined);
  assert.throws(() => loadDomainProvider({ DOMAIN_PROVIDER: 'cloudflare' }));
  assert.throws(() => loadDomainProvider({ DOMAIN_PROVIDER: 'other' }));
});

void test('domain provisioning returns evidence', async () => {
  const provider = createCloudflareDomainProvider(config, (url, init) => {
    assert.equal(
      url,
      'https://api.cloudflare.com/client/v4/zones/' +
        config.zoneId +
        '/custom_hostnames',
    );
    assert.equal(init?.method, 'POST');
    assert.equal(
      init?.body,
      JSON.stringify({ hostname, ssl: { method: 'txt', type: 'dv' } }),
    );
    return Promise.resolve(Response.json(receipt));
  });
  assert.deepEqual(await provider.provision(hostname), {
    provider: 'cloudflare',
    reference,
    hostname,
    hostnameStatus: 'pending',
    certificateStatus: 'pending_validation',
    ownershipRecord: receipt.result.ownership_verification,
  });
});

void test('hostname readback requires correlation', async () => {
  const provider = createCloudflareDomainProvider(config, (url, init) => {
    assert.equal(
      url,
      'https://api.cloudflare.com/client/v4/zones/' +
        config.zoneId +
        '/custom_hostnames/' +
        reference,
    );
    assert.equal(init?.method, 'GET');
    return Promise.resolve(Response.json(receipt));
  });
  const result = await provider.inspect(reference, hostname);
  assert.equal(result.reference, reference);
  await assert.rejects(provider.inspect(reference, 'other.example.test'));
  await assert.rejects(provider.provision('https://example.test'));
});
