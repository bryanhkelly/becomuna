import {
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';

const DUMMY_CREDENTIAL_HASH =
  'scrypt$16384$8$5$YmVjb211bmEtYXV0aC1kdW1teS1zYWx0$YWQ-qCf6FWgMEh8BhECt6iCrdNtcQ_ARZnrO8vCFUFDxOHm56xmc4tut_b9WSBMbO60a7ufa0KBaiFy4Sao6yA';
const ACCESS_CODE_MINIMUM = 12;
const ACCESS_CODE_MAXIMUM = 256;
const EMAIL_MAXIMUM = 320;
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_MAXIMUM_MEMORY = 64 * 1024 * 1024;
const SCRYPT_COST = 16_384;
// OWASP's setting for 16 MiB of memory. Passwords stored before it used one
// pass and stay valid.
const SCRYPT_PASSES = 5;
const EARLIER_SCRYPT_PASSES = 1;

function scrypt(code: string, salt: Buffer, keyLength: number, passes: number) {
  return new Promise<Buffer>((resolve, reject) => {
    scryptCallback(
      code,
      salt,
      keyLength,
      { N: SCRYPT_COST, r: 8, p: passes, maxmem: SCRYPT_MAXIMUM_MEMORY },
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

/** The username a parent chose for a child: 3 to 30 characters, never an email. */
export const CHILD_USERNAME = '^[A-Za-z0-9][A-Za-z0-9._\\-]{1,28}[A-Za-z0-9]$';

/** What someone signs in with: an email address, or a child's username. */
export function normalizeSignInName(value: string): string {
  const name = value.trim().toLowerCase();
  return new RegExp(CHILD_USERNAME).test(name)
    ? name
    : normalizeAccessEmail(value);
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
  const key = await scrypt(accessCode, salt, SCRYPT_KEY_LENGTH, SCRYPT_PASSES);
  return [
    'scrypt',
    String(SCRYPT_COST),
    '8',
    String(SCRYPT_PASSES),
    salt.toString('base64url'),
    key.toString('base64url'),
  ].join('$');
}

/** Whether a stored password still uses the setting before the current one. */
export function usesEarlierAccessSetting(encodedHash: string): boolean {
  return encodedHash.startsWith(
    `scrypt$${SCRYPT_COST}$8$${EARLIER_SCRYPT_PASSES}$`,
  );
}

export async function verifyAccessCode(
  accessCode: string,
  encodedHash?: string,
): Promise<boolean> {
  const value = encodedHash || DUMMY_CREDENTIAL_HASH;
  const parts = value.split('$');
  const passes = Number(parts[3]);
  if (
    parts.length !== 6 ||
    parts[0] !== 'scrypt' ||
    parts[1] !== String(SCRYPT_COST) ||
    parts[2] !== '8' ||
    (passes !== SCRYPT_PASSES && passes !== EARLIER_SCRYPT_PASSES)
  ) {
    return false;
  }
  try {
    const salt = Buffer.from(parts[4] ?? '', 'base64url');
    const expected = Buffer.from(parts[5] ?? '', 'base64url');
    const actual = await scrypt(accessCode, salt, expected.length, passes);
    // Spend what a current password costs, so the time taken does not show
    // which emails have an account with an earlier one.
    if (passes < SCRYPT_PASSES)
      await scrypt(accessCode, salt, expected.length, SCRYPT_PASSES - passes);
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

export const ACCESS_ATTEMPT_WINDOW_SECONDS = 15 * 60;

/** Counts one access attempt against each limit, narrowest first. A school or
 * a family shares one network address, so the address alone allows more than
 * one person's mistakes. For a password, the tight limit belongs to the email
 * and address together: a stranger who knows an email uses up their own
 * allowance, not the owner's. The wider limit per email still bounds guessing
 * from many addresses at once. */
export function accessAttemptLimits(
  kind: string,
  email: string,
  address: string,
): { scope: string; limit: number }[] {
  const perAddress = {
    scope: digestRateLimitScope(`${kind}:address:${address}`),
    limit: 50,
  };
  const perEmail = `${kind}:email:${email}`;
  if (kind !== 'login') {
    return [{ scope: digestRateLimitScope(perEmail), limit: 5 }, perAddress];
  }
  return [
    {
      scope: digestRateLimitScope(`${perEmail}:address:${address}`),
      limit: 5,
    },
    { scope: digestRateLimitScope(perEmail), limit: 30 },
    perAddress,
  ];
}
