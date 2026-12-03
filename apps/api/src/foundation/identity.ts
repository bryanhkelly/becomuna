import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { ApiError } from './errors.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface VerifiedIdentity {
  issuer: string;
  subject: string;
  expiresAt: Date;
  email?: string;
  emailVerified: boolean;
}

export interface IdentityVerifier {
  verify(token: string): Promise<VerifiedIdentity>;
}

export function createIdentityVerifier(options: {
  issuer: string;
  audience: string;
  jwksUri: string;
}): IdentityVerifier {
  const keys = createRemoteJWKSet(new URL(options.jwksUri));
  return {
    async verify(token: string): Promise<VerifiedIdentity> {
      try {
        const { payload } = await jwtVerify(token, keys, {
          issuer: options.issuer,
          audience: options.audience,
          algorithms: ['RS256'],
        });
        if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
          throw new Error('subject');
        }
        if (typeof payload.exp !== 'number') {
          throw new Error('expiry');
        }
        const emailClaim = payload['email'];
        const email =
          typeof emailClaim === 'string' &&
          emailClaim.length > 0 &&
          emailClaim.length <= 320
            ? emailClaim
            : undefined;
        return {
          issuer: options.issuer,
          subject: payload.sub,
          expiresAt: new Date(payload.exp * 1000),
          emailVerified:
            payload['email_verified'] === true && email !== undefined,
          ...(email ? { email } : {}),
        };
      } catch (error) {
        if (error instanceof ApiError) {
          throw error;
        }
        throw new ApiError(
          401,
          'unauthenticated',
          'Authentication is required.',
        );
      }
    },
  };
}

export function createSessionCredential(): {
  credential: string;
  digest: string;
} {
  const credential = randomBytes(32).toString('base64url');
  return { credential, digest: digestCredential(credential) };
}

export function digestCredential(credential: string): string {
  return createHash('sha256').update(credential).digest('hex');
}

export function deterministicId(parts: readonly string[]): string {
  const hash = createHash('sha256').update(parts.join('\0')).digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function newId(): string {
  return randomUUID();
}

export function bearerCredential(header: string | undefined): string {
  if (!header?.startsWith('Bearer ')) {
    throw new ApiError(401, 'unauthenticated', 'Authentication is required.');
  }
  const credential = header.slice('Bearer '.length).trim();
  if (credential.length < 20 || credential.length > 512) {
    throw new ApiError(401, 'unauthenticated', 'Authentication is required.');
  }
  return credential;
}

export function requireUuid(value: string, field: string): string {
  if (!UUID_PATTERN.test(value)) {
    throw new ApiError(
      400,
      'invalid_request',
      'The request could not be validated.',
      {
        fields: { [field]: ['must be a uuid'] },
      },
    );
  }
  return value;
}
