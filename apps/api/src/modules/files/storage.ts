import { createHash, timingSafeEqual } from 'node:crypto';
import { encode, hmac, storedBytes } from '../../foundation/request-signing.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const mime = /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/;
const digest = /^[0-9a-f]{64}$/;
const maximumBytes = 100 * 1024 * 1024;

export interface StoredObject {
  organizationId: string;
  assetId: string;
  contentType: string;
  size: number;
  sha256: string;
}

export interface R2Credentials {
  accountId: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  namespace: string;
}

export interface UploadTarget {
  url: string;
  headers: Record<string, string>;
  expiresInSeconds: number;
}

/** Stable private storage contract; provider details stay in the adapter. */
export interface FileStorage {
  key(object: StoredObject): string;
  createUpload(object: StoredObject, expiresInSeconds?: number): UploadTarget;
  /** `fileName` is what the browser calls the file if the person saves it. */
  createDownload(
    object: StoredObject,
    expiresInSeconds?: number,
    fileName?: string,
  ): string;
  deleteAbandonedObject(object: StoredObject): Promise<void>;
  verifyUpload(object: StoredObject): Promise<void>;
}

function objectKey(object: StoredObject): string {
  if (
    !uuid.test(object.organizationId) ||
    !uuid.test(object.assetId) ||
    !mime.test(object.contentType) ||
    object.contentType.length > 127 ||
    !digest.test(object.sha256) ||
    !Number.isSafeInteger(object.size) ||
    object.size < 1 ||
    object.size > maximumBytes
  ) {
    throw new Error('Invalid file declaration');
  }
  return `assets/${object.organizationId}/${object.assetId}`;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * Private transport only. Callers must authorize and persist the exact upload
 * declaration before signing; the adapter does not grant business access.
 * A dedicated bucket or scoped credentials must enforce namespace isolation.
 */
export function createR2Storage(
  configuration: R2Credentials,
  request: typeof fetch = fetch,
  clock: () => Date = () => new Date(),
): FileStorage {
  const config = { ...configuration };
  if (
    !/^[a-f0-9]{32}$/.test(config.accountId) ||
    !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(config.bucket) ||
    !/^[a-z0-9][a-z0-9-]{0,62}$/.test(config.namespace) ||
    !config.accessKeyId ||
    !config.secretAccessKey
  ) {
    throw new Error('Private storage configuration is invalid');
  }

  const host = `${config.accountId}.r2.cloudflarestorage.com`;

  function sign(
    method: 'PUT' | 'GET' | 'HEAD' | 'DELETE',
    object: StoredObject,
    expiresInSeconds: number,
    fileName?: string,
  ): string {
    const key = objectKey(object);
    if (
      !Number.isInteger(expiresInSeconds) ||
      expiresInSeconds < 1 ||
      expiresInSeconds > 900
    ) {
      throw new Error('Invalid storage URL lifetime');
    }
    const path = [config.bucket, config.namespace, ...key.split('/')]
      .map(encode)
      .join('/');
    const stamp = clock()
      .toISOString()
      .replace(/[:-]|\.\d{3}/g, '');
    const day = stamp.slice(0, 8);
    const scope = `${day}/auto/s3/aws4_request`;
    const headers =
      method === 'PUT'
        ? `content-type:${object.contentType}\nhost:${host}\nif-none-match:*\n`
        : `host:${host}\n`;
    const signedHeaders =
      method === 'PUT' ? 'content-type;host;if-none-match' : 'host';
    const parameters: Record<string, string> = {
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': `${config.accessKeyId}/${scope}`,
      'X-Amz-Date': stamp,
      'X-Amz-Expires': String(expiresInSeconds),
      'X-Amz-SignedHeaders': signedHeaders,
    };
    if (config.sessionToken) {
      parameters['X-Amz-Security-Token'] = config.sessionToken;
    }
    if (fileName !== undefined) {
      parameters['response-content-disposition'] =
        `inline; filename*=UTF-8''${encode(fileName)}`;
    }
    const query = Object.keys(parameters)
      .sort()
      .map((key) => `${encode(key)}=${encode(parameters[key]!)}`)
      .join('&');
    const canonical = [method, '/' + path, query, headers, signedHeaders];
    canonical.push('UNSIGNED-PAYLOAD');
    const signingKey = hmac(
      hmac(hmac(hmac('AWS4' + config.secretAccessKey, day), 'auto'), 's3'),
      'aws4_request',
    );
    const requestDigest = sha256(canonical.join('\n'));
    const message = ['AWS4-HMAC-SHA256', stamp, scope, requestDigest];
    const signature = hmac(signingKey, message.join('\n')).toString('hex');
    return `https://${host}/${path}?${query}&X-Amz-Signature=${signature}`;
  }

  return {
    key: objectKey,
    createUpload(object: StoredObject, expiresInSeconds = 180): UploadTarget {
      return {
        url: sign('PUT', object, expiresInSeconds),
        headers: {
          'Content-Type': object.contentType,
          'If-None-Match': '*',
        },
        expiresInSeconds,
      };
    },
    // Only expose after authorization, verification and quarantine clearance.
    createDownload(
      object: StoredObject,
      expiresInSeconds = 60,
      fileName?: string,
    ): string {
      return sign('GET', object, expiresInSeconds, fileName);
    },
    /** Internal maintenance only; the caller must hold a terminal cleanup claim. */
    async deleteAbandonedObject(object: StoredObject): Promise<void> {
      const deletion = await request(sign('DELETE', object, 60), {
        method: 'DELETE',
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
      });
      await deletion.body?.cancel();
      if (deletion.status !== 204 && deletion.status !== 404) {
        throw new Error('Storage deletion not confirmed');
      }
      const probe = await request(sign('HEAD', object, 60), {
        method: 'HEAD',
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
      });
      await probe.body?.cancel();
      if (probe.status !== 404) {
        throw new Error('Storage object absence not confirmed');
      }
    },
    /**
     * Verify actual bytes, not a client digest or provider ETag. The caller
     * must not publish or attach an asset merely because a URL was issued.
     */
    async verifyUpload(object: StoredObject): Promise<void> {
      const declared = { ...object };
      const response = await request(sign('GET', declared, 180), {
        method: 'GET',
        headers: storedBytes,
        redirect: 'error',
        signal: AbortSignal.timeout(120_000),
      });
      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('Storage object could not be verified');
      }
      const hash = createHash('sha256');
      let size = 0;
      try {
        if (
          response.status !== 200 ||
          response.headers.get('content-length') !== String(declared.size) ||
          response.headers.get('content-type') !== declared.contentType ||
          response.headers.has('content-encoding')
        ) {
          const found = (name: string) => response.headers.get(name) ?? 'none';
          throw new Error(
            `Storage object metadata mismatch: status ${response.status}, length ${found('content-length')} of ${declared.size}, type ${found('content-type')} for ${declared.contentType}, encoding ${found('content-encoding')}`,
          );
        }
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          const value: unknown = chunk.value;
          if (!(value instanceof Uint8Array)) {
            throw new Error('Storage object returned invalid bytes');
          }
          size += value.byteLength;
          if (size > declared.size) {
            throw new Error('Storage object exceeded declared size');
          }
          hash.update(value);
        }
        if (
          size !== declared.size ||
          !timingSafeEqual(hash.digest(), Buffer.from(declared.sha256, 'hex'))
        ) {
          throw new Error('Storage object integrity mismatch');
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
    },
  };
}
