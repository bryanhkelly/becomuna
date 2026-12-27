import assert from 'node:assert/strict';
import test from 'node:test';
import { createCloudflareDomainProvider } from '../src/modules/launch/cloudflare-domains.js';
import {
  DomainProviderError,
  domainReady,
  isPlatformHostname,
} from '../src/modules/launch/domain-provider.js';
import { loadDomainProvider } from '../src/modules/launch/domain-configuration.js';

const config = {
  apiToken: 'synthetic-token',
  zoneId: 'a'.repeat(32),
  target: 'sites.platform.test',
};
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
      JSON.stringify({ hostname, ssl: { method: 'http', type: 'dv' } }),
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

void test('a hostname the provider already has is found, not registered again', async () => {
  const seen: string[] = [];
  let known = false;
  const provider = createCloudflareDomainProvider(config, (url, init) => {
    const search = (url as string).includes('?hostname=');
    seen.push(`${init?.method} ${search ? 'search' : 'hostname'}`);
    if (search) {
      return Promise.resolve(
        Response.json({ success: true, result: known ? [receipt.result] : [] }),
      );
    }
    known = true;
    return Promise.resolve(Response.json(receipt));
  });
  await provider.ensure(hostname);
  await provider.ensure(hostname);
  assert.deepEqual(seen, [
    'GET search',
    'POST hostname',
    'GET search',
    'GET hostname',
  ]);
});

void test('a failed search registers nothing', async () => {
  const methods: unknown[] = [];
  const provider = createCloudflareDomainProvider(config, (_url, init) => {
    methods.push(init?.method);
    return Promise.resolve(new Response('no', { status: 403 }));
  });
  await assert.rejects(provider.ensure(hostname), /unconfirmed/);
  assert.deepEqual(methods, ['GET']);
});

void test('a domain is ready only with its certificate', () => {
  const at = (hostnameStatus: string, certificateStatus: string) =>
    domainReady({
      provider: 'cloudflare',
      reference,
      hostname,
      hostnameStatus,
      certificateStatus,
    });
  assert.equal(at('active', 'active'), true);
  assert.equal(at('active', 'pending_validation'), false);
  assert.equal(at('pending', 'active'), false);
});

void test('no site can connect a name of the platform', () => {
  const own = (name: string) =>
    isPlatformHostname(name, 'sites.platform.test', 'https://app.example.test');
  for (const name of [
    'platform.test',
    'www.platform.test',
    'sites.platform.test',
    'app.example.test',
  ]) {
    assert.equal(own(name), true, name);
  }
  assert.equal(own('www.school.test'), false);
  assert.equal(own('notplatform.test'), false);
  // A bare domain as the target would make its whole ending the platform's.
  assert.throws(() =>
    createCloudflareDomainProvider({ ...config, target: 'platform.test' }),
  );
});

void test('provider errors expose safe failure classifications without claiming a write was refused', async () => {
  const rejected = createCloudflareDomainProvider(config, () =>
    Promise.resolve(new Response('sensitive provider body', { status: 403 })),
  );
  await assert.rejects(rejected.provision(hostname), (error: unknown) => {
    assert.ok(error instanceof DomainProviderError);
    assert.equal(error.kind, 'http');
    assert.equal(error.operation, 'provision');
    assert.equal(error.httpStatus, 403);
    assert.equal(error.mayHaveApplied, true);
    assert.doesNotMatch(error.message, /sensitive|synthetic-token/);
    return true;
  });
  const transport = createCloudflareDomainProvider(config, () =>
    Promise.reject(new Error('raw provider exception')),
  );
  await assert.rejects(transport.ensure(hostname), (error: unknown) => {
    assert.ok(error instanceof DomainProviderError);
    assert.equal(error.kind, 'transport');
    assert.equal(error.operation, 'search');
    assert.equal(error.mayHaveApplied, false);
    assert.doesNotMatch(error.message, /raw provider exception/);
    return true;
  });
});

void test('malformed or ambiguous provider readback fails closed without registering another hostname', async () => {
  const methods: unknown[] = [];
  const ambiguous = createCloudflareDomainProvider(config, (_url, init) => {
    methods.push(init?.method);
    return Promise.resolve(
      Response.json({
        success: true,
        result: [receipt.result, { ...receipt.result, id: 'c'.repeat(32) }],
      }),
    );
  });
  await assert.rejects(ambiguous.ensure(hostname), (error: unknown) => {
    assert.ok(error instanceof DomainProviderError);
    assert.equal(error.kind, 'correlation');
    assert.equal(error.mayHaveApplied, false);
    return true;
  });
  assert.deepEqual(methods, ['GET']);
  const malformed = createCloudflareDomainProvider(config, () =>
    Promise.resolve(Response.json({ success: true, result: null })),
  );
  await assert.rejects(malformed.provision(hostname), (error: unknown) => {
    assert.ok(error instanceof DomainProviderError);
    assert.equal(error.kind, 'invalid_response');
    assert.equal(error.mayHaveApplied, true);
    return true;
  });
});
