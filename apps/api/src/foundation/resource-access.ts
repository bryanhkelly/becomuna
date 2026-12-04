import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto';

export interface ResourceAccessContext {
  organizationId: string;
  resourceId: string;
  versionId: string;
}

export interface ResourceAccessKeys {
  keyId: string;
  encryptionKey: Buffer;
  fingerprintKey: Buffer;
}

function contextBytes(context: ResourceAccessContext): Buffer {
  return Buffer.from(
    JSON.stringify([
      'becomuna-resource-access-v1',
      context.organizationId,
      context.resourceId,
      context.versionId,
    ]),
  );
}

function validateKeys(keys: ResourceAccessKeys): void {
  if (
    !/^[A-Za-z0-9_-]{1,64}$/.test(keys.keyId) ||
    keys.encryptionKey.length !== 32 ||
    keys.fingerprintKey.length !== 32 ||
    keys.encryptionKey.equals(keys.fingerprintKey)
  ) {
    throw new Error('Invalid resource access key configuration');
  }
}

function decodeSegment(value: string, length?: number): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error('Invalid resource access envelope');
  }
  const bytes = Buffer.from(value, 'base64url');
  if (
    bytes.toString('base64url') !== value ||
    (length !== undefined && bytes.length !== length)
  ) {
    throw new Error('Invalid resource access envelope');
  }
  return bytes;
}

/**
 * The ciphertext is deliberately randomized. The separately keyed fingerprint
 * is stable for an exact access URL and version context, not globally linkable.
 * Persist and compare the fingerprint on command replay, never the envelope.
 * This primitive neither grants access nor retrieves a stored credential.
 */
export function sealResourceAccess(
  accessUrl: string,
  context: ResourceAccessContext,
  keys: ResourceAccessKeys,
): { envelope: string; fingerprint: string } {
  validateKeys(keys);
  if (!accessUrl || Buffer.byteLength(accessUrl) > 4096) {
    throw new Error('Invalid resource access material');
  }
  const aad = contextBytes(context);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keys.encryptionKey, nonce);
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([
    cipher.update(accessUrl, 'utf8'),
    cipher.final(),
  ]);
  const envelope = [
    'v1',
    keys.keyId,
    nonce.toString('base64url'),
    encrypted.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
  ].join('.');
  const fingerprint = createHmac('sha256', keys.fingerprintKey)
    .update(aad)
    .update(Buffer.from([0]))
    .update(accessUrl, 'utf8')
    .digest('hex');
  return { envelope, fingerprint };
}

/** The caller must establish live authorization before invoking this helper. */
export function openResourceAccess(
  envelope: string,
  context: ResourceAccessContext,
  keys: ResourceAccessKeys,
): string {
  validateKeys(keys);
  try {
    const [version, keyId, nonce, encrypted, tag, ...extra] =
      envelope.split('.');
    if (
      version !== 'v1' ||
      keyId !== keys.keyId ||
      !nonce ||
      !encrypted ||
      !tag ||
      extra.length ||
      envelope.length > 12000
    ) {
      throw new Error('Invalid resource access envelope');
    }
    const decipher = createDecipheriv(
      'aes-256-gcm',
      keys.encryptionKey,
      decodeSegment(nonce, 12),
    );
    decipher.setAAD(contextBytes(context));
    decipher.setAuthTag(decodeSegment(tag, 16));
    return Buffer.concat([
      decipher.update(decodeSegment(encrypted)),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    throw new Error('Resource access material is unavailable');
  }
}

/** Missing configuration leaves protected registration disabled. Partial or
 * malformed configuration must never fall back to plaintext or a test key.
 */
export function loadResourceAccessKeys(
  environment: NodeJS.ProcessEnv = process.env,
): ResourceAccessKeys | undefined {
  const keyId = environment['RESOURCE_ACCESS_KEY_ID'];
  const encryption = environment['RESOURCE_ACCESS_ENCRYPTION_KEY'];
  const fingerprint = environment['RESOURCE_ACCESS_FINGERPRINT_KEY'];
  if (
    keyId === undefined &&
    encryption === undefined &&
    fingerprint === undefined
  ) {
    return undefined;
  }
  if (!keyId || !encryption || !fingerprint) {
    throw new Error('Resource access key configuration is incomplete');
  }
  try {
    const keys = {
      keyId,
      encryptionKey: decodeSegment(encryption, 32),
      fingerprintKey: decodeSegment(fingerprint, 32),
    };
    validateKeys(keys);
    return keys;
  } catch {
    throw new Error('Invalid resource access key configuration');
  }
}
