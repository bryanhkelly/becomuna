import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  requireCleanObject,
  type FileScanner,
  type ScanDecision,
} from './quarantine.js';
import { storedBytes } from '../../foundation/request-signing.js';
import type { FileStorage, StoredObject } from './storage.js';

export interface ClearedMedia {
  bytes: Uint8Array;
  sha256: string;
  contentType: 'image/png' | 'image/jpeg' | 'image/webp';
  clearance: Readonly<ScanDecision>;
}

export interface MediaDerivative {
  sourceSha256: string;
  sha256: string;
  contentType: 'image/png';
  processor: 'ffmpeg-thumbnail-v1';
  width: number;
  height: number;
  bytes: Uint8Array;
}

export interface MediaProcessor {
  thumbnail(
    media: Readonly<ClearedMedia>,
    maximumDimension: number,
  ): Promise<MediaDerivative>;
}

const inputFormats = {
  'image/png': 'png_pipe',
  'image/jpeg': 'jpeg_pipe',
  'image/webp': 'webp_pipe',
} as const;

function digest(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Private processing of exact, authorized, scan-cleared source bytes.
 * Never accepts a URL, filesystem path or caller-supplied FFmpeg flags.
 * Run the processor with OS resource isolation before production activation.
 */
export function createImageProcessor(): MediaProcessor {
  let busy = false;
  return {
    async thumbnail(media, maximumDimension) {
      if (
        busy ||
        !Number.isInteger(maximumDimension) ||
        maximumDimension < 32 ||
        maximumDimension > 1024 ||
        media.bytes.byteLength < 1 ||
        media.bytes.byteLength > 10 * 1024 * 1024 ||
        !Object.hasOwn(inputFormats, media.contentType) ||
        media.clearance.verdict !== 'clean' ||
        media.clearance.sha256 !== media.sha256 ||
        !media.clearance.provider.trim() ||
        !media.clearance.reference.trim()
      ) {
        throw new Error('Media processing unavailable');
      }
      const bytes = Buffer.from(media.bytes);
      if (digest(bytes) !== media.sha256) {
        throw new Error('Media processing unavailable');
      }
      const size = String(maximumDimension);
      const filter =
        "scale=w='min(" +
        size +
        ",iw)':h='min(" +
        size +
        ",ih)':force_original_aspect_ratio=decrease";
      const args = [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostdin',
        '-max_alloc',
        '67108864',
        '-protocol_whitelist',
        'pipe',
        '-f',
        inputFormats[media.contentType],
        '-threads',
        '1',
        '-max_pixels',
        '16000000',
        '-i',
        'pipe:0',
        '-map',
        '0:v:0',
        '-filter_threads',
        '1',
        '-vf',
        filter,
        '-frames:v',
        '1',
        '-an',
        '-sn',
        '-dn',
        '-map_metadata',
        '-1',
        '-threads',
        '1',
        '-pix_fmt',
        'rgba',
        '-f',
        'image2pipe',
        '-c:v',
        'png',
        'pipe:1',
      ];
      busy = true;
      try {
        const result = await new Promise<Buffer>((resolve, reject) => {
          const child = execFile(
            'ffmpeg',
            args,
            {
              encoding: 'buffer',
              timeout: 15_000,
              killSignal: 'SIGKILL',
              maxBuffer: 8 * 1024 * 1024,
              windowsHide: true,
            },
            (error, stdout) => {
              if (error) reject(new Error('Media processing failed'));
              else resolve(stdout);
            },
          );
          child.stdin?.on('error', () => child.kill('SIGKILL'));
          child.stdin?.end(bytes);
        });
        if (
          result.length < 33 ||
          result.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
          result.subarray(12, 16).toString('ascii') !== 'IHDR'
        ) {
          throw new Error('Media output invalid');
        }
        const width = result.readUInt32BE(16);
        const height = result.readUInt32BE(20);
        if (
          width < 1 ||
          height < 1 ||
          width > maximumDimension ||
          height > maximumDimension
        ) {
          throw new Error('Media output invalid');
        }
        return {
          sourceSha256: media.sha256,
          sha256: digest(result),
          contentType: 'image/png',
          processor: 'ffmpeg-thumbnail-v1',
          width,
          height,
          bytes: result,
        };
      } finally {
        busy = false;
      }
    },
  };
}

/** Internal processing of an already-authorized private storage declaration.
 * The scanner and storage are trusted composition dependencies. Never expose
 * the signed read URL or accept an arbitrary URL from a business caller.
 * Returns bytes and lineage only, not an activated or published asset.
 */
export async function thumbnailStoredImage(
  storage: FileStorage,
  scanner: FileScanner,
  processor: MediaProcessor,
  object: Readonly<StoredObject>,
  maximumDimension: number,
  request: typeof fetch = fetch,
): Promise<MediaDerivative> {
  const source = Object.freeze({ ...object });
  const contentType = source.contentType;
  if (
    (contentType !== 'image/png' &&
      contentType !== 'image/jpeg' &&
      contentType !== 'image/webp') ||
    !Number.isSafeInteger(source.size) ||
    source.size < 1 ||
    source.size > 10 * 1024 * 1024 ||
    !/^[0-9a-f]{64}$/.test(source.sha256) ||
    !Number.isInteger(maximumDimension) ||
    maximumDimension < 32 ||
    maximumDimension > 1024
  ) {
    throw new Error('Media source unavailable');
  }
  storage.key(source);
  const clearance = await requireCleanObject(scanner, source);
  const response = await request(storage.createDownload(source), {
    method: 'GET',
    headers: storedBytes,
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  }).catch(() => {
    throw new Error('Media source unavailable');
  });
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Media source unavailable');
  const chunks: Uint8Array[] = [];
  let size = 0;
  const hash = createHash('sha256');
  try {
    if (
      response.status !== 200 ||
      response.headers.get('content-length') !== String(source.size) ||
      response.headers.get('content-type') !== contentType ||
      response.headers.has('content-encoding')
    ) {
      throw new Error('Media source unavailable');
    }
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      const value: unknown = chunk.value;
      if (!(value instanceof Uint8Array)) {
        throw new Error('Media source unavailable');
      }
      size += value.byteLength;
      if (size > source.size) throw new Error('Media source unavailable');
      hash.update(value);
      chunks.push(value);
    }
    if (size !== source.size || hash.digest('hex') !== source.sha256) {
      throw new Error('Media source unavailable');
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return processor.thumbnail(
    {
      bytes: Buffer.concat(chunks, size),
      sha256: source.sha256,
      contentType,
      clearance,
    },
    maximumDimension,
  );
}
