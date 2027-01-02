import { createHash } from 'node:crypto';
import { storedBytes } from '../../foundation/request-signing.js';
import type { FileStorage, StoredObject } from './storage.js';

const maximumManifestBytes = 8_000_000;

/** Internal transport for an already authorized, activated managed JSON object. */
export async function readVerifiedJson(
  storage: Pick<FileStorage, 'createDownload'>,
  object: StoredObject,
  request: typeof fetch = fetch,
): Promise<unknown> {
  return JSON.parse(
    await readVerifiedText(storage, object, 'application/json', request),
  ) as unknown;
}

/** The checked text of an authorized object of one expected type. */
export async function readVerifiedText(
  storage: Pick<FileStorage, 'createDownload'>,
  object: StoredObject,
  contentType: 'application/json' | 'text/vtt',
  request: typeof fetch = fetch,
): Promise<string> {
  const declared = { ...object };
  if (
    declared.contentType !== contentType ||
    !Number.isSafeInteger(declared.size) ||
    declared.size < 1 ||
    declared.size > maximumManifestBytes ||
    !/^[a-f0-9]{64}$/.test(declared.sha256)
  ) {
    throw new Error('Invalid managed JSON declaration');
  }
  const response = await request(storage.createDownload(declared, 60), {
    method: 'GET',
    headers: storedBytes,
    redirect: 'error',
    signal: AbortSignal.timeout(60_000),
  });
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('Managed JSON bytes unavailable');
  }
  const hash = createHash('sha256');
  const bytes = Buffer.alloc(declared.size);
  let offset = 0;
  try {
    if (
      response.status !== 200 ||
      response.headers.get('content-length') !== String(declared.size) ||
      response.headers.get('content-type') !== declared.contentType ||
      response.headers.has('content-encoding')
    ) {
      throw new Error('Managed JSON metadata mismatch');
    }
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      const value: unknown = chunk.value;
      if (!(value instanceof Uint8Array)) {
        throw new Error('Managed JSON returned invalid bytes');
      }
      if (value.byteLength > declared.size - offset) {
        throw new Error('Managed JSON exceeded declared size');
      }
      bytes.set(value, offset);
      hash.update(value);
      offset += value.byteLength;
    }
    if (offset !== declared.size || hash.digest('hex') !== declared.sha256) {
      throw new Error('Managed JSON integrity mismatch');
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
