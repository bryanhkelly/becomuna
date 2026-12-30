import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { compactVerify, decodeProtectedHeader, importJWK } from 'jose';
import { badgeDocument } from '../src/modules/files/award-document.js';
import {
  badgeSigning,
  bakeBadge,
  signBadge,
  signBadgeStatus,
  type BadgeAward,
} from '../src/modules/files/open-badge.js';

const pem = (bits = 2048) =>
  generateKeyPairSync('rsa', {
    modulusLength: bits,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
const current = pem();
const earlier = pem();
const origin = 'https://api.example.org';
const publicUrl = 'https://app.example.org/verify/synthetic-code';
const configured = await badgeSigning({
  BECOMUNA_API_ORIGIN: origin,
  BECOMUNA_BADGE_SIGNING_KEYS: `${current.privateKey}${earlier.publicKey}`,
});
assert.ok(configured);
const signing = configured;

const award: BadgeAward = {
  issuance_id: '00000000-0000-4000-8000-000000000001',
  credential_version_id: '00000000-0000-4000-8000-000000000002',
  issuer_organization_id: '00000000-0000-4000-8000-000000000003',
  verification_code: 'synthetic-code',
  award_kind: 'digital_badge',
  title: 'Good <listener> & friend',
  issuer_name: 'Issuer & Co.',
  class_title: 'Listening in the evening',
  recipient_name: 'Lena Quill',
  issued_at: new Date('2026-12-01T12:00:00.789Z'),
  expires_at: new Date('2028-12-01T12:00:00Z'),
  award_source: 'class_completion',
  verified_minutes: null,
  skills: ['Listening'],
  shows_name: false,
  recipient_email: null,
};

type Body = Record<string, unknown> & {
  issuer: { id: string };
  credentialSubject: Record<string, unknown>;
};

/** Checks a token the way the specification tells a verifier to. */
async function verified(token: string): Promise<Body> {
  const header = decodeProtectedHeader(token);
  assert.deepEqual(Object.keys(header).sort(), ['alg', 'kid', 'typ']);
  assert.equal(header.alg, 'RS256');
  const jwk = signing.publicKeys.get(header.kid?.split('/').at(-1) ?? '');
  assert.ok(jwk);
  assert.equal(jwk.kid, header.kid);
  assert.equal('d' in jwk, false);
  const { payload } = await compactVerify(token, await importJWK(jwk, 'RS256'));
  const body = JSON.parse(Buffer.from(payload).toString('utf8')) as Body;
  assert.equal(body['iss'], body.issuer.id);
  assert.equal(body['jti'], body['id']);
  assert.equal(body['sub'], body.credentialSubject['id']);
  assert.equal(body['nbf'], Date.parse(String(body['validFrom'])) / 1000);
  return body;
}

void test('a badge is a signed credential that names nobody by default', async () => {
  const body = await verified(await signBadge(signing, award, publicUrl));
  assert.deepEqual(body['type'], [
    'VerifiableCredential',
    'OpenBadgeCredential',
  ]);
  assert.equal(body['id'], publicUrl);
  assert.equal(body['validFrom'], '2026-12-01T12:00:00Z');
  assert.equal(body['exp'], Date.parse(String(body['validUntil'])) / 1000);
  assert.equal('identifier' in body.credentialSubject, false);
  assert.ok(!JSON.stringify(body).includes('Quill'));
});

void test('an allowed name comes with a salted hash of the email, never the email', async () => {
  const body = await verified(
    await signBadge(
      signing,
      { ...award, shows_name: true, recipient_email: 'lena@example.test' },
      publicUrl,
    ),
  );
  const [name, email] = body.credentialSubject['identifier'] as {
    identityHash: string;
    salt: string;
  }[];
  assert.ok(email);
  assert.equal(name?.identityHash, 'Lena Quill');
  const digest = createHash('sha256')
    .update(`lena@example.test${email.salt}`)
    .digest('hex');
  assert.equal(email.identityHash, `sha256$${digest}`);
  assert.ok(!JSON.stringify(body).includes('lena@example.test'));
});

void test('the status list says whether this badge was withdrawn', async () => {
  for (const revoked of [false, true]) {
    const body = await verified(
      await signBadgeStatus(signing, {
        code: award.verification_code,
        issuer_organization_id: award.issuer_organization_id,
        issuer_name: award.issuer_name,
        issued_at: award.issued_at,
        revoked,
      }),
    );
    const list = String(body.credentialSubject['encodedList']);
    assert.equal(list[0], 'u');
    const bits = gunzipSync(Buffer.from(list.slice(1), 'base64url'));
    assert.equal(bits.length * 8, 131_072);
    assert.equal((bits[0] ?? 0) >> 7, revoked ? 1 : 0);
  }
});

void test('the credential sits directly after the opening tag, once', () => {
  const image = badgeDocument(award, publicUrl).bytes;
  const baked = bakeBadge(image, 'header.payload.signature');
  assert.match(
    Buffer.from(baked).toString('utf8'),
    /^<svg xmlns:openbadges="https:\/\/purl\.imsglobal\.org\/ob\/v3p0" [^>]+><openbadges:credential verify="header\.payload\.signature"><\/openbadges:credential><title/,
  );
  assert.throws(() => bakeBadge(baked, 'another.one.here'));
});

void test('signing is off without keys and refuses unusable settings', async () => {
  assert.equal(await badgeSigning({ BECOMUNA_API_ORIGIN: origin }), undefined);
  assert.equal(signing.publicKeys.size, 2);
  const escaped = await badgeSigning({
    BECOMUNA_API_ORIGIN: origin,
    BECOMUNA_BADGE_SIGNING_KEYS: current.privateKey.replaceAll('\n', '\\n'),
  });
  assert.equal(escaped?.kid, signing.kid);
  const refused: [string | undefined, string][] = [
    [undefined, current.privateKey],
    ['http://api.example.org', current.privateKey],
    [origin, 'not a key'],
    [origin, current.publicKey],
    [origin, pem(1024).privateKey],
  ];
  for (const [address, keys] of refused)
    await assert.rejects(
      badgeSigning({
        BECOMUNA_API_ORIGIN: address,
        BECOMUNA_BADGE_SIGNING_KEYS: keys,
      }),
      /BECOMUNA_BADGE_SIGNING_KEYS/,
    );
});
