import { createHash, createHmac } from 'node:crypto';

/**
 * Where meeting recordings are stored: the recordings folder of one
 * S3-compatible (Cloudflare R2) bucket per deployment. LiveKit Egress
 * uploads there with these credentials, so they should be a token limited to
 * this bucket. Secrets come from hosting configuration only.
 */
export interface RecordingStorageConfiguration {
  accountId: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** The S3 upload LiveKit Egress receives (protobuf `S3Upload`). */
export interface EgressS3Upload {
  access_key: string;
  secret: string;
  region: string;
  endpoint: string;
  bucket: string;
  force_path_style: boolean;
}

export interface RecordingStorage {
  egressUpload(): EgressS3Upload;
  /** A short-lived address that downloads the file under `fileName`. */
  downloadUrl(key: string, fileName: string, expiresInSeconds?: number): string;
  /** Deletes the file; one already gone counts as deleted. */
  deleteObject(key: string): Promise<void>;
}

const keys = [
  'RECORDING_R2_ACCOUNT_ID',
  'RECORDING_R2_BUCKET',
  'RECORDING_R2_ACCESS_KEY_ID',
  'RECORDING_R2_SECRET_ACCESS_KEY',
] as const;

export const recordingKey = /^recordings\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.mp4$/;

/** All four settings or none; a partial configuration is an error. */
export function loadRecordingStorageConfiguration(
  environment: NodeJS.ProcessEnv = process.env,
): RecordingStorageConfiguration | undefined {
  const values = keys.map((key) => environment[key]?.trim() || undefined);
  if (values.every((value) => value === undefined)) return undefined;
  const [accountId, bucket, accessKeyId, secretAccessKey] = values;
  if (
    !accountId ||
    !/^[a-f0-9]{32}$/.test(accountId) ||
    !bucket ||
    !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) ||
    !accessKeyId ||
    !secretAccessKey
  ) {
    throw new Error('Recording storage configuration is incomplete or invalid');
  }
  return { accountId, bucket, accessKeyId, secretAccessKey };
}

function encode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (character) => '%' + character.charCodeAt(0).toString(16).toUpperCase(),
  );
}

function hmac(key: string | Buffer, value: string): Buffer {
  return createHmac('sha256', key).update(value).digest();
}

export function createRecordingStorage(
  configuration: RecordingStorageConfiguration,
  request: typeof fetch = fetch,
  clock: () => Date = () => new Date(),
): RecordingStorage {
  const config = { ...configuration };
  const host = `${config.accountId}.r2.cloudflarestorage.com`;

  /** A SigV4 query-signed address for one recording object. */
  function sign(
    method: 'GET' | 'DELETE' | 'HEAD',
    key: string,
    expiresInSeconds: number,
    extra: Record<string, string> = {},
  ): string {
    if (!recordingKey.test(key)) throw new Error('Invalid recording key');
    if (
      !Number.isInteger(expiresInSeconds) ||
      expiresInSeconds < 1 ||
      expiresInSeconds > 900
    ) {
      throw new Error('Invalid storage URL lifetime');
    }
    const path = [config.bucket, ...key.split('/')].map(encode).join('/');
    const stamp = clock()
      .toISOString()
      .replace(/[:-]|\.\d{3}/g, '');
    const day = stamp.slice(0, 8);
    const scope = `${day}/auto/s3/aws4_request`;
    const parameters: Record<string, string> = {
      ...extra,
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': `${config.accessKeyId}/${scope}`,
      'X-Amz-Date': stamp,
      'X-Amz-Expires': String(expiresInSeconds),
      'X-Amz-SignedHeaders': 'host',
    };
    const query = Object.keys(parameters)
      .sort()
      .map((name) => `${encode(name)}=${encode(parameters[name]!)}`)
      .join('&');
    const canonical = [
      method,
      '/' + path,
      query,
      `host:${host}\n`,
      'host',
      'UNSIGNED-PAYLOAD',
    ].join('\n');
    const signingKey = hmac(
      hmac(hmac(hmac('AWS4' + config.secretAccessKey, day), 'auto'), 's3'),
      'aws4_request',
    );
    const message = [
      'AWS4-HMAC-SHA256',
      stamp,
      scope,
      createHash('sha256').update(canonical).digest('hex'),
    ].join('\n');
    const signature = hmac(signingKey, message).toString('hex');
    return `https://${host}/${path}?${query}&X-Amz-Signature=${signature}`;
  }

  return {
    egressUpload: () => ({
      access_key: config.accessKeyId,
      secret: config.secretAccessKey,
      region: 'auto',
      endpoint: `https://${host}`,
      bucket: config.bucket,
      force_path_style: true,
    }),
    downloadUrl(key, fileName, expiresInSeconds = 300) {
      const safe = fileName.replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 100);
      return sign('GET', key, expiresInSeconds, {
        'response-content-disposition': `attachment; filename="${safe || 'recording'}.mp4"`,
        'response-content-type': 'video/mp4',
      });
    },
    async deleteObject(key) {
      const deletion = await request(sign('DELETE', key, 60), {
        method: 'DELETE',
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
      });
      await deletion.body?.cancel();
      if (deletion.status !== 204 && deletion.status !== 404) {
        throw new Error(`Recording deletion failed (${deletion.status})`);
      }
    },
  };
}
