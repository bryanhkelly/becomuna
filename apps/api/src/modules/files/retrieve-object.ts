import { createHash } from 'node:crypto';
import { storedBytes } from '../../foundation/request-signing.js';
import type { FileStorage, StoredObject } from './storage.js';

/** Reads a stored object's bytes, whole and unaltered, or fails. */
export async function retrieveObject(
  storage: FileStorage,
  object: StoredObject,
  maxBytes: number,
): Promise<Uint8Array> {
  const response = await fetch(storage.createDownload(object, 60), {
    method: 'GET',
    headers: storedBytes,
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  const reader: ReadableStreamDefaultReader<Uint8Array> | undefined =
    response.body?.getReader();
  if (!reader) throw new Error('Artifact storage returned no bytes');
  try {
    if (
      !response.ok ||
      object.size < 1 ||
      object.size > maxBytes ||
      response.headers.get('content-length') !== String(object.size) ||
      response.headers.get('content-type') !== object.contentType ||
      response.headers.has('content-encoding')
    )
      throw new Error('Artifact metadata mismatch');
    const bytes = new Uint8Array(object.size);
    let offset = 0;
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      if (offset + result.value.length > object.size)
        throw new Error('Artifact exceeds declared size');
      bytes.set(result.value, offset);
      offset += result.value.length;
    }
    if (
      offset !== object.size ||
      createHash('sha256').update(bytes).digest('hex') !== object.sha256
    ) {
      throw new Error('Artifact integrity check failed');
    }
    return bytes;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
