import { createHash } from 'node:crypto';
import { ApiError } from '../../foundation/errors.js';
import { storedBytes } from '../../foundation/request-signing.js';
import type { SiteMediaObject, SiteMediaSigner } from './contracts.js';

const rasterTypes = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
]);
const maxBytes = 10 * 1024 * 1024;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const sha256 = /^[a-f0-9]{64}$/;

function notFound(): ApiError {
  return new ApiError(404, 'not_found', 'Website media is unavailable.');
}
function failed(): ApiError {
  return new ApiError(
    503,
    'service_unavailable',
    'Website media is unavailable.',
  );
}

// Each read holds a whole picture in memory until its digest is checked.
const maxReads = 6;
let reads = 0;
const waiting: (() => void)[] = [];
async function admitted<T>(work: () => Promise<T>): Promise<T> {
  if (reads < maxReads) reads++;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    return await work();
  } finally {
    // A waiting read takes this one's place.
    const next = waiting.shift();
    if (next) next();
    else reads--;
  }
}

/** Resolve a same-origin media request against the current authorized
 * publication projection, never by a tenant-provided storage key or URL.
 * A host must resolve the publication (or separate authorized preview) on
 * each request before passing its media. Returned bytes are verified against
 * the immutable size and digest and must be served as a raster with nosniff.
 * No redirect or signed storage URL is returned to the browser.
 */
export async function readHostMedia(
  authorized: readonly SiteMediaObject[],
  assetId: string,
  digest: string,
  sign: SiteMediaSigner,
  request: typeof fetch = fetch,
) {
  if (!uuid.test(assetId) || !sha256.test(digest)) throw notFound();
  const matches = authorized.filter(
    (item) => item.assetId === assetId && item.sha256 === digest,
  );
  const source = matches[0];
  if (
    !source ||
    matches.some(
      (item) =>
        item.organizationId !== source.organizationId ||
        item.contentType !== source.contentType ||
        item.size !== source.size,
    ) ||
    !rasterTypes.has(source.contentType) ||
    !Number.isSafeInteger(source.size) ||
    source.size < 1 ||
    source.size > maxBytes
  )
    throw notFound();
  return admitted(() => read(source, digest, sign, request));
}

async function read(
  source: SiteMediaObject,
  digest: string,
  sign: SiteMediaSigner,
  request: typeof fetch,
) {
  let response: Response;
  try {
    const url = new URL(sign(source, 30));
    if (url.protocol !== 'https:' || url.username || url.password)
      throw failed();
    response = await request(url, {
      method: 'GET',
      headers: storedBytes,
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw failed();
  }
  const reader = response.body?.getReader();
  if (!reader) throw failed();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const hash = createHash('sha256');
  try {
    if (
      response.status !== 200 ||
      response.headers.get('content-type') !== source.contentType ||
      response.headers.get('content-length') !== String(source.size) ||
      response.headers.has('content-encoding')
    )
      throw failed();
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      const chunk: unknown = result.value;
      if (!(chunk instanceof Uint8Array)) throw failed();
      size += chunk.byteLength;
      if (size > source.size) throw failed();
      chunks.push(chunk);
      hash.update(chunk);
    }
    if (size !== source.size || hash.digest('hex') !== digest) throw failed();
    return {
      bytes: Buffer.concat(chunks, size),
      contentType: source.contentType,
      sha256: digest,
      headers: {
        'Content-Type': source.contentType,
        'Content-Length': String(size),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    };
  } catch {
    throw failed();
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
