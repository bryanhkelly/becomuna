import {
  createHash,
  createPrivateKey,
  createPublicKey,
  type KeyObject,
} from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { calculateJwkThumbprint, CompactSign, exportJWK, type JWK } from 'jose';
import type { AwardDocument } from './award-document.js';
import { ServiceSettingsError } from '../../foundation/service-settings.js';

/**
 * Open Badges 3.0 (1EdTech): a badge as a credential any wallet or verifier
 * can check without an account here. It is signed as a VC-JWT and baked into
 * the badge image. https://www.imsglobal.org/spec/ob/v3p0
 */

const badgeBase = '/api/v1/open-badges';

export interface BadgeSigning {
  /** Public HTTPS origin of this API. Issued badges point to it for good. */
  origin: string;
  key: KeyObject;
  kid: string;
  /** Every key a badge was signed with, by the name badges know it by. */
  publicKeys: ReadonlyMap<string, JWK>;
}

/**
 * Reads BECOMUNA_BADGE_SIGNING_KEYS and BECOMUNA_API_ORIGIN. Without keys,
 * badges are plain images. The first key signs; the rest, private or public,
 * are earlier keys still published so that badges they signed keep checking.
 */
export async function badgeSigning(
  environment: Record<string, string | undefined>,
): Promise<BadgeSigning | undefined> {
  const pems = environment['BECOMUNA_BADGE_SIGNING_KEYS']
    ?.replaceAll('\\n', '\n')
    .match(/-----BEGIN ([A-Z ]+)-----[\s\S]+?-----END \1-----/g);
  if (!environment['BECOMUNA_BADGE_SIGNING_KEYS']?.trim()) return undefined;
  const origin = environment['BECOMUNA_API_ORIGIN']?.trim();
  const url = origin && URL.canParse(origin) ? new URL(origin) : undefined;
  if (url?.protocol !== 'https:' || url.origin !== origin?.replace(/\/$/, ''))
    throw new ServiceSettingsError(
      'BECOMUNA_BADGE_SIGNING_KEYS requires BECOMUNA_API_ORIGIN, a bare HTTPS origin',
    );
  let signer: { key: KeyObject; kid: string } | undefined;
  const publicKeys = new Map<string, JWK>();
  for (const [index, pem] of (pems ?? []).entries()) {
    let key: KeyObject;
    let shared: KeyObject;
    try {
      const secret = pem.includes('PRIVATE KEY');
      key = secret ? createPrivateKey(pem) : createPublicKey(pem);
      shared = secret ? createPublicKey(pem) : key;
    } catch {
      // Never repeat key material, not even in an error.
      throw new ServiceSettingsError(
        'BECOMUNA_BADGE_SIGNING_KEYS holds a key that cannot be read',
      );
    }
    if (
      shared.asymmetricKeyType !== 'rsa' ||
      (shared.asymmetricKeyDetails?.modulusLength ?? 0) < 2048
    )
      throw new ServiceSettingsError(
        'BECOMUNA_BADGE_SIGNING_KEYS must hold RSA keys of 2048 bits or more',
      );
    const jwk = await exportJWK(shared);
    const kid = await calculateJwkThumbprint(jwk);
    publicKeys.set(kid, {
      ...jwk,
      alg: 'RS256',
      use: 'sig',
      kid: `${url.origin}${badgeBase}/keys/${kid}`,
    });
    if (index === 0 && key.type === 'private') signer = { key, kid };
  }
  if (!signer)
    throw new ServiceSettingsError(
      'BECOMUNA_BADGE_SIGNING_KEYS must start with an RSA private key in PEM form',
    );
  return { origin: url.origin, ...signer, publicKeys };
}

export interface BadgeAward extends AwardDocument {
  credential_version_id: string;
  verification_code: string;
  issuer_organization_id: string;
  summary?: string | null;
  criteria?: string | null;
  /** True once the learner, or a minor's guardian, allowed the name. */
  shows_name: boolean;
  recipient_email: string | null;
}

export function issuerProfile(
  signing: BadgeSigning,
  organizationId: string,
  name: string,
) {
  return {
    id: `${signing.origin}${badgeBase}/issuers/${organizationId}`,
    type: ['Profile'],
    name,
  };
}

/** Whole seconds, because the signature repeats these dates in seconds. */
function seconds(value: Date) {
  return Math.floor(value.getTime() / 1000);
}

function stamp(value: Date) {
  return `${new Date(seconds(value) * 1000).toISOString().slice(0, 19)}Z`;
}

function identityHash(value: string, salt: string) {
  return `sha256$${createHash('sha256').update(`${value}${salt}`, 'utf8').digest('hex')}`;
}

/**
 * The credential. The image is made to be posted anywhere, so it says who
 * earned it only when they allowed that: by name, and by a salted hash of
 * their email that lets a wallet match them. Otherwise it carries only an
 * identifier that is different on every award.
 */
export function badgeCredential(
  signing: BadgeSigning,
  award: BadgeAward,
  publicUrl: string,
) {
  const status = `${signing.origin}${badgeBase}/status/${encodeURIComponent(award.verification_code)}`;
  const learned =
    award.class_title && award.class_title !== award.title
      ? award.class_title
      : award.title;
  const salt = createHash('sha256')
    .update(`open-badge-salt:${award.verification_code}`)
    .digest('hex')
    .slice(0, 32);
  const identifiers = award.shows_name
    ? [
        {
          type: 'IdentityObject',
          hashed: false,
          identityHash: award.recipient_name,
          identityType: 'name',
        },
        ...(award.recipient_email
          ? [
              {
                type: 'IdentityObject',
                hashed: true,
                identityHash: identityHash(award.recipient_email, salt),
                identityType: 'emailAddress',
                salt,
              },
            ]
          : []),
      ]
    : [];
  const skills = award.skills ?? [];
  return {
    '@context': [
      'https://www.w3.org/ns/credentials/v2',
      'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json',
    ],
    id: publicUrl,
    type: ['VerifiableCredential', 'OpenBadgeCredential'],
    name: award.title,
    issuer: issuerProfile(
      signing,
      award.issuer_organization_id,
      award.issuer_name,
    ),
    validFrom: stamp(award.issued_at),
    ...(award.expires_at ? { validUntil: stamp(award.expires_at) } : {}),
    credentialSubject: {
      id: `urn:uuid:${award.issuance_id}`,
      type: ['AchievementSubject'],
      ...(identifiers.length ? { identifier: identifiers } : {}),
      achievement: {
        id: `urn:uuid:${award.credential_version_id}`,
        type: ['Achievement'],
        achievementType: 'Badge',
        name: award.title,
        description: award.summary || `Awarded for completing ${learned}.`,
        criteria: {
          narrative: award.criteria || `Complete ${learned}.`,
        },
        ...(skills.length ? { tag: skills } : {}),
      },
    },
    credentialStatus: {
      id: `${status}#0`,
      type: 'BitstringStatusListEntry',
      statusPurpose: 'revocation',
      statusListIndex: '0',
      statusListCredential: status,
    },
    credentialSchema: [
      {
        id: 'https://purl.imsglobal.org/spec/ob/v3p0/schema/json/ob_v3p0_achievementcredential_schema.json',
        type: '1EdTechJsonSchemaValidator2019',
      },
    ],
  };
}

function sign(
  signing: BadgeSigning,
  credential: { id: string; issuer: { id: string } },
  claims: { sub: string; from: Date; until?: Date | null | undefined },
) {
  return new CompactSign(
    Buffer.from(
      JSON.stringify({
        ...credential,
        iss: credential.issuer.id,
        jti: credential.id,
        sub: claims.sub,
        nbf: seconds(claims.from),
        ...(claims.until ? { exp: seconds(claims.until) } : {}),
      }),
      'utf8',
    ),
  )
    .setProtectedHeader({
      alg: 'RS256',
      typ: 'JWT',
      kid: `${signing.origin}${badgeBase}/keys/${signing.kid}`,
    })
    .sign(signing.key);
}

export function signBadge(
  signing: BadgeSigning,
  award: BadgeAward,
  publicUrl: string,
) {
  const credential = badgeCredential(signing, award, publicUrl);
  return sign(signing, credential, {
    sub: credential.credentialSubject.id,
    from: award.issued_at,
    until: award.expires_at,
  });
}

/** Whether one badge was withdrawn, as a W3C Bitstring Status List with that
 * badge in first place. Each badge has its own list, so no list says how many
 * badges there are or lets anyone look for the others. */
export function signBadgeStatus(
  signing: BadgeSigning,
  award: {
    code: string;
    issuer_organization_id: string;
    issuer_name: string;
    issued_at: Date;
    revoked: boolean;
  },
) {
  const id = `${signing.origin}${badgeBase}/status/${encodeURIComponent(award.code)}`;
  // The shortest list the specification allows: 131,072 entries.
  const bits = Buffer.alloc(16_384);
  if (award.revoked) bits[0] = 0b1000_0000;
  return sign(
    signing,
    {
      '@context': ['https://www.w3.org/ns/credentials/v2'],
      id,
      type: ['VerifiableCredential', 'BitstringStatusListCredential'],
      issuer: issuerProfile(
        signing,
        award.issuer_organization_id,
        award.issuer_name,
      ),
      validFrom: stamp(award.issued_at),
      credentialSubject: {
        id: `${id}#list`,
        type: 'BitstringStatusList',
        statusPurpose: 'revocation',
        encodedList: `u${gzipSync(bits).toString('base64url')}`,
      },
    } as { id: string; issuer: { id: string } },
    { sub: `${id}#list`, from: award.issued_at },
  );
}

/** Puts the signed credential in the image, directly after its opening tag. */
export function bakeBadge(svg: Uint8Array, token: string): Uint8Array {
  const markup = Buffer.from(svg).toString('utf8');
  if (!markup.startsWith('<svg ') || markup.includes('openbadges:credential'))
    throw new Error('The badge image cannot carry a credential');
  const end = markup.indexOf('>');
  return Buffer.from(
    `<svg xmlns:openbadges="https://purl.imsglobal.org/ob/v3p0"${markup.slice(4, end + 1)}` +
      `<openbadges:credential verify="${token}"></openbadges:credential>${markup.slice(end + 1)}`,
    'utf8',
  );
}
