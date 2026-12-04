import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSignatureProvider } from '../src/modules/signatures/configuration.js';
import { createDropboxSignProvider } from '../src/modules/signatures/dropbox-sign.js';

const config = {
  apiKey: 'synthetic-key',
  clientId: 'client-id',
  testMode: true,
};
const input = {
  envelopeId: '11111111-1111-4111-8111-111111111111',
  title: 'Synthetic agreement',
  document: Buffer.from('%PDF-test'),
  signers: [
    {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Synthetic signer',
      email: 'signer@example.test',
    },
  ],
};
const receipt = {
  signature_request: {
    signature_request_id: 'request-id',
    metadata: { becomuna_envelope_id: input.envelopeId },
    signatures: [
      { signature_id: 'signer-id', signer_email_address: 'signer@example.test' },
    ],
  },
};

void test('signature provider requires an explicit test or production mode', () => {
  assert.equal(loadSignatureProvider({}), undefined);
  const environment = {
    SIGNATURE_PROVIDER: 'dropbox_sign',
    DROPBOX_SIGN_API_KEY: 'synthetic-key',
    DROPBOX_SIGN_CLIENT_ID: 'client-id',
  };
  assert.throws(() => loadSignatureProvider(environment), /incomplete/);
  assert.equal(
    loadSignatureProvider({ ...environment, DROPBOX_SIGN_TEST_MODE: 'true' })
      ?.name,
    'dropbox_sign',
  );
});

void test('embedded request binds the document, envelope and exact signer', async () => {
  const provider = createDropboxSignProvider(config, (url, init) => {
    assert.equal(
      url,
      'https://api.hellosign.com/v3/signature_request/create_embedded',
    );
    assert.equal(init?.method, 'POST');
    assert.ok(init?.body instanceof FormData);
    assert.equal(init.body.get('test_mode'), '1');
    assert.equal(
      init.body.get('metadata[becomuna_envelope_id]'),
      input.envelopeId,
    );
    assert.equal(
      init.body.get('signers[0][email_address]'),
      'signer@example.test',
    );
    assert.ok(init.body.get('files[0]') instanceof Blob);
    return Promise.resolve(Response.json(receipt));
  });
  assert.deepEqual(await provider.createEmbedded(input), {
    provider: 'dropbox_sign',
    reference: 'request-id',
    testMode: true,
    signers: [{ id: input.signers[0]?.id, reference: 'signer-id' }],
  });
});

void test('a lost or unrelated envelope receipt never triggers a second creation', async () => {
  for (const request of [
    () => Promise.reject(new Error('network error')),
    () => Promise.resolve(Response.json({})),
    () => Promise.resolve(new Response('private failure', { status: 500 })),
  ]) {
    let calls = 0;
    const provider = createDropboxSignProvider(config, () => {
      calls += 1;
      return request();
    });
    await assert.rejects(provider.createEmbedded(input), { code: 'unconfirmed' });
    assert.equal(calls, 1);
  }
});

void test('signing URL is short-lived and provider-hosted', async () => {
  const now = Date.parse('2026-12-04T18:00:00Z');
  const expires = now / 1000 + 300;
  for (const url of [
    'https://app.hellosign.com/editor/embeddedSign?token=synthetic',
    'https://untrusted.example.test/embeddedSign',
  ]) {
    const provider = createDropboxSignProvider(
      config,
      (endpoint) => {
        assert.equal(
          endpoint,
          'https://api.hellosign.com/v3/embedded/sign_url/signer-id',
        );
        return Promise.resolve(
          Response.json({ embedded: { sign_url: url, expires_at: expires } }),
        );
      },
      () => now,
    );
    if (url.startsWith('https://app.hellosign.com/')) {
      assert.deepEqual(await provider.getSigningUrl('signer-id'), {
        url,
        expiresAt: new Date(expires * 1000).toISOString(),
      });
    } else {
      await assert.rejects(provider.getSigningUrl('signer-id'), {
        code: 'unavailable',
      });
    }
  }
});
