import { createHash } from 'node:crypto';
import { connect as connectTcp, type Socket } from 'node:net';
import { connect as connectTls } from 'node:tls';
import type { FileScanner, ScanDecision } from './quarantine.js';
import { storedBytes } from '../../foundation/request-signing.js';
import type { FileStorage, StoredObject } from './storage.js';
import {
  filledSettings,
  IncompleteServiceSettings,
  ServiceSettingsError,
} from '../../foundation/service-settings.js';

export interface ClamavConfiguration {
  host: string;
  port: number;
  /** Wrap the clamd connection in TLS, for a clamd behind a TLS proxy. */
  tls: boolean;
  timeoutMs: number;
}

const chunkLimit = 64 * 1024;

function open(config: ClamavConfiguration): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = config.tls
      ? connectTls({
          host: config.host,
          port: config.port,
          servername: config.host,
        })
      : connectTcp({ host: config.host, port: config.port });
    socket.setTimeout(config.timeoutMs, () => {
      socket.destroy(new Error('Scanner timed out'));
    });
    socket.once('error', reject);
    socket.once(config.tls ? 'secureConnect' : 'connect', () => {
      socket.off('error', reject);
      resolve(socket);
    });
  });
}

/** Collects one NUL-terminated clamd reply (z-prefixed commands). */
function reply(socket: Socket): Promise<string> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    const finish = () => {
      const text = Buffer.concat(parts).toString('utf8');
      const end = text.indexOf('\0');
      resolve((end === -1 ? text : text.slice(0, end)).trim());
    };
    socket.on('data', (data: Buffer) => {
      parts.push(data);
      if (data.includes(0)) {
        socket.removeAllListeners('end');
        finish();
        socket.end();
      }
    });
    socket.once('end', finish);
    socket.once('error', reject);
  });
}

function write(socket: Socket, data: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.write(data, (error) => (error ? reject(error) : resolve()));
  });
}

function frame(data: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.byteLength);
  return Buffer.concat([length, Buffer.from(data)]);
}

/** Interprets a clamd INSTREAM reply; anything unexpected is indeterminate. */
export function clamavVerdict(answer: string): ScanDecision['verdict'] {
  if (/^stream: OK$/.test(answer)) return 'clean';
  if (/^stream: .+ FOUND$/.test(answer)) return 'infected';
  return 'indeterminate';
}

/**
 * ClamAV through clamd's INSTREAM command. Bytes come from private storage
 * through a short-lived signed read, are hashed while they stream, and a
 * clean verdict is returned only when the digest and size match the declared
 * object. clamd's StreamMaxLength must allow the 100 MiB upload ceiling.
 */
export function createClamavScanner(
  config: ClamavConfiguration,
  storage: FileStorage,
  request: typeof fetch = fetch,
  clock: () => Date = () => new Date(),
): FileScanner {
  async function version(): Promise<string> {
    const socket = await open(config);
    const answer = reply(socket);
    await write(socket, Buffer.from('zVERSION\0'));
    return answer;
  }

  return {
    async scan(object: Readonly<StoredObject>): Promise<ScanDecision> {
      const engine = await version();
      const response = await request(
        storage.createDownload({ ...object }, 180),
        {
          method: 'GET',
          headers: storedBytes,
          redirect: 'error',
          signal: AbortSignal.timeout(config.timeoutMs),
        },
      );
      const reader = response.ok ? response.body?.getReader() : undefined;
      if (!reader) {
        await response.body?.cancel();
        throw new Error('Stored object could not be read for scanning');
      }
      const socket = await open(config);
      const answer = reply(socket);
      const hash = createHash('sha256');
      let size = 0;
      try {
        await write(socket, Buffer.from('zINSTREAM\0'));
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          const value: unknown = chunk.value;
          if (!(value instanceof Uint8Array)) {
            throw new Error('Stored object returned invalid bytes');
          }
          size += value.byteLength;
          if (size > object.size) {
            throw new Error('Stored object exceeds its declaration');
          }
          hash.update(value);
          for (let at = 0; at < value.byteLength; at += chunkLimit) {
            await write(socket, frame(value.subarray(at, at + chunkLimit)));
          }
        }
        await write(socket, Buffer.alloc(4));
      } catch (error) {
        socket.destroy();
        await reader.cancel().catch(() => undefined);
        throw error;
      }
      const result = await answer;
      const sha256 = hash.digest('hex');
      const verdict =
        size === object.size && sha256 === object.sha256
          ? clamavVerdict(result)
          : 'indeterminate';
      return {
        provider: 'clamav',
        reference: `${engine.slice(0, 200)} | ${result.slice(0, 200)} | ${clock().toISOString()}`,
        sha256,
        verdict,
      };
    },
  };
}

/** The provider recorded on every file accepted while scanning was off. */
export const skippedScanProvider = 'skipped';

/** Accepts every file and records, truthfully, that it was not scanned. */
export function createSkippingScanner(
  clock: () => Date = () => new Date(),
): FileScanner {
  return {
    skips: true,
    scan: (object) =>
      Promise.resolve({
        provider: skippedScanProvider,
        reference: `Not scanned: FILE_SCANNER_SKIP was on | ${clock().toISOString()}`,
        sha256: object.sha256,
        verdict: 'skipped',
      }),
  };
}

/**
 * An absent scanner is allowed (activation then answers 503). A partial or
 * unknown configuration is an error, never an implicit synthetic scanner.
 * FILE_SCANNER_SKIP=1 switches scanning off on purpose; ClamAV settings may
 * stay in place meanwhile and are still checked.
 */
export function loadFileScanner(
  storage: FileStorage | undefined,
  settings: NodeJS.ProcessEnv = process.env,
): FileScanner | undefined {
  const environment = filledSettings(settings);
  const skip = environment['FILE_SCANNER_SKIP']?.trim() || '0';
  if (skip !== '0' && skip !== '1') {
    throw new ServiceSettingsError('FILE_SCANNER_SKIP must be 0 or 1');
  }
  const scanner = loadClamavScanner(storage, environment);
  return skip === '1' ? createSkippingScanner() : scanner;
}

function loadClamavScanner(
  storage: FileStorage | undefined,
  environment: NodeJS.ProcessEnv,
): FileScanner | undefined {
  const provider = environment['FILE_SCANNER_PROVIDER']?.trim();
  const host = environment['CLAMAV_HOST']?.trim();
  if (provider === undefined && host === undefined) return undefined;
  if (provider !== 'clamav') {
    throw new ServiceSettingsError(
      'File scanner provider is unsupported: FILE_SCANNER_PROVIDER must be clamav',
    );
  }
  if (!host) {
    throw new IncompleteServiceSettings('File scanner', ['CLAMAV_HOST']);
  }
  if (!storage) {
    throw new ServiceSettingsError('File scanner requires private storage');
  }
  const port = Number(environment['CLAMAV_PORT'] ?? '3310');
  const timeoutMs = Number(environment['CLAMAV_TIMEOUT_MS'] ?? '120000');
  const tls = environment['CLAMAV_TLS'] ?? '0';
  if (
    !/^[A-Za-z0-9.-]+$/.test(host) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1000 ||
    timeoutMs > 600_000 ||
    (tls !== '0' && tls !== '1')
  ) {
    throw new ServiceSettingsError(
      'File scanner configuration is invalid: check CLAMAV_HOST, CLAMAV_PORT, CLAMAV_TLS and CLAMAV_TIMEOUT_MS',
    );
  }
  return createClamavScanner(
    { host, port, tls: tls === '1', timeoutMs },
    storage,
  );
}
