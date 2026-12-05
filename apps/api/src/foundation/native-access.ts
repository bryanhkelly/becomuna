import {
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';

const DUMMY_CREDENTIAL_HASH =
  'scrypt$16384$8$1$YmVjb211bmEtYXV0aC1kdW1teS1zYWx0$Y__zgB5l6wPtWDhQ80daKlONY6VXwd4ehHzMr5CXyozND-1TxEkHTGvIkVNNkS3ESMNi3lVeaVAE31mYZcjGyw';
const ACCESS_CODE_MINIMUM = 12;
const ACCESS_CODE_MAXIMUM = 256;
const EMAIL_MAXIMUM = 320;
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_MAXIMUM_MEMORY = 64 * 1024 * 1024;

function scrypt(code: string, salt: Buffer, keyLength: number, cost: number) {
  return new Promise<Buffer>((resolve, reject) => {
    scryptCallback(
      code,
      salt,
      keyLength,
      { N: cost, r: 8, p: 1, maxmem: SCRYPT_MAXIMUM_MEMORY },
      (error, derivedKey) => {
        if (error) reject(error);
        else resolve(derivedKey);
      },
    );
  });
}

export function normalizeAccessEmail(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (
    normalized.length === 0 ||
    normalized.length > EMAIL_MAXIMUM ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)
  ) {
    throw new Error('A valid email address is required.');
  }
  return normalized;
}

export function validateAccessCode(value: string): string {
  if (
    value.length < ACCESS_CODE_MINIMUM ||
    value.length > ACCESS_CODE_MAXIMUM ||
    value.trim() !== value
  ) {
    throw new Error(
      `The private access code must contain ${ACCESS_CODE_MINIMUM} to ${ACCESS_CODE_MAXIMUM} characters.`,
    );
  }
  return value;
}

export async function hashAccessCode(accessCode: string): Promise<string> {
  validateAccessCode(accessCode);
  const salt = randomBytes(24);
  const key = await scrypt(accessCode, salt, SCRYPT_KEY_LENGTH, 16_384);
  return [
    'scrypt',
    '16384',
    '8',
    '1',
    salt.toString('base64url'),
    key.toString('base64url'),
  ].join('$');
}

export async function verifyAccessCode(
  accessCode: string,
  encodedHash?: string,
): Promise<boolean> {
  const value = encodedHash || DUMMY_CREDENTIAL_HASH;
  const parts = value.split('$');
  if (
    parts.length !== 6 ||
    parts[0] !== 'scrypt' ||
    parts[1] !== '16384' ||
    parts[2] !== '8' ||
    parts[3] !== '1'
  ) {
    return false;
  }
  try {
    const salt = Buffer.from(parts[4] ?? '', 'base64url');
    const expected = Buffer.from(parts[5] ?? '', 'base64url');
    const actual = await scrypt(accessCode, salt, expected.length, 16_384);
    return (
      actual.length === expected.length && timingSafeEqual(actual, expected)
    );
  } catch {
    return false;
  }
}

export function createInvitationCode(): string {
  return randomBytes(24).toString('base64url');
}

export function digestInvitationCode(code: string): string {
  return createHash('sha256').update(code, 'utf8').digest('hex');
}

export function digestRateLimitScope(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
