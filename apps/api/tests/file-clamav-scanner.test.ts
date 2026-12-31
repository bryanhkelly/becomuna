import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer, type AddressInfo } from 'node:net';
import test from 'node:test';
import {
  clamavVerdict,
  createClamavScanner,
  loadFileScanner,
} from '../src/modules/files/clamav-scanner.js';
import { requireCleanObject } from '../src/modules/files/quarantine.js';
import type {
  FileStorage,
  StoredObject,
} from '../src/modules/files/storage.js';

const eicar = Buffer.from('synthetic-malware-marker');

/** A minimal clamd: VERSION and INSTREAM, flagging one marker string. */
async function fakeClamd(): Promise<{
  port: number;
  close: () => void;
  streamed: Buffer[];
}> {
  const streamed: Buffer[] = [];
  const server = createServer((socket) => {
    let buffer = Buffer.alloc(0);
    let command: string | undefined;
    const body: Buffer[] = [];
    socket.on('data', (data: Buffer) => {
      buffer = Buffer.concat([buffer, data]);
      if (command === undefined) {
        const end = buffer.indexOf(0);
        if (end === -1) return;
        command = buffer.subarray(0, end).toString();
        buffer = buffer.subarray(end + 1);
        if (command === 'zVERSION') {
          socket.end('ClamAV 1.4.1/27500/Sat Dec 20 09:00:00 2026\0');
          return;
        }
      }
      while (buffer.length >= 4) {
        const length = buffer.readUInt32BE(0);
        if (length === 0) {
          const all = Buffer.concat(body);
          streamed.push(all);
          socket.end(
            all.includes(eicar)
              ? 'stream: Synthetic-Test-Signature FOUND\0'
              : 'stream: OK\0',
          );
          return;
        }
        if (buffer.length < 4 + length) return;
        body.push(buffer.subarray(4, 4 + length));
        buffer = buffer.subarray(4 + length);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as AddressInfo | null)?.port ?? 0,
    close: () => server.close(),
    streamed,
  };
}

function declare(bytes: Buffer): StoredObject {
  return {
    organizationId: '10000000-0000-4000-8000-000000000001',
    assetId: '20000000-0000-4000-8000-000000000001',
    contentType: 'application/pdf',
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

const storage = {
  createDownload: () => 'https://storage.test/object',
} as unknown as FileStorage;

function serve(bytes: Buffer): typeof fetch {
  return () => Promise.resolve(new Response(bytes));
}

void test('clamd replies map to verdicts', () => {
  assert.equal(clamavVerdict('stream: OK'), 'clean');
  assert.equal(clamavVerdict('stream: Win.Test.EICAR_HDB-1 FOUND'), 'infected');
  assert.equal(
    clamavVerdict('INSTREAM size limit exceeded. ERROR'),
    'indeterminate',
  );
  assert.equal(clamavVerdict(''), 'indeterminate');
});

void test('a clean object streams to clamd and binds to its digest', async () => {
  const clamd = await fakeClamd();
  try {
    const bytes = Buffer.alloc(200_000, 7);
    const object = declare(bytes);
    const scanner = createClamavScanner(
      { host: '127.0.0.1', port: clamd.port, tls: false, timeoutMs: 5000 },
      storage,
      serve(bytes),
    );
    const decision = await scanner.scan(object);
    assert.equal(decision.verdict, 'clean');
    assert.equal(decision.provider, 'clamav');
    assert.equal(decision.sha256, object.sha256);
    assert.match(decision.reference, /^ClamAV 1\.4\.1/);
    assert.ok(clamd.streamed[0]?.equals(bytes));
  } finally {
    clamd.close();
  }
});

void test('a flagged object is infected', async () => {
  const clamd = await fakeClamd();
  try {
    const bytes = Buffer.concat([Buffer.from('%PDF '), eicar]);
    const scanner = createClamavScanner(
      { host: '127.0.0.1', port: clamd.port, tls: false, timeoutMs: 5000 },
      storage,
      serve(bytes),
    );
    assert.equal((await scanner.scan(declare(bytes))).verdict, 'infected');
  } finally {
    clamd.close();
  }
});

void test('bytes that differ from the declaration are never clean', async () => {
  const clamd = await fakeClamd();
  try {
    const bytes = Buffer.from('declared bytes');
    const object = declare(bytes);
    const scanner = createClamavScanner(
      { host: '127.0.0.1', port: clamd.port, tls: false, timeoutMs: 5000 },
      storage,
      serve(Buffer.from('swapped bytes!')),
    );
    const decision = await scanner.scan(object);
    assert.equal(decision.verdict, 'indeterminate');
    assert.notEqual(decision.sha256, object.sha256);
    await assert.rejects(
      createClamavScanner(
        { host: '127.0.0.1', port: clamd.port, tls: false, timeoutMs: 5000 },
        storage,
        serve(Buffer.from('declared bytes plus more')),
      ).scan(object),
      /exceeds/,
    );
  } finally {
    clamd.close();
  }
});

void test('an unreachable scanner fails closed', async () => {
  const scanner = createClamavScanner(
    { host: '127.0.0.1', port: 1, tls: false, timeoutMs: 2000 },
    storage,
    serve(Buffer.from('x')),
  );
  await assert.rejects(scanner.scan(declare(Buffer.from('x'))));
});

void test('scanner configuration has no synthetic fallback', () => {
  assert.equal(loadFileScanner(storage, {}), undefined);
  assert.throws(
    () => loadFileScanner(storage, { FILE_SCANNER_PROVIDER: 'none' }),
    /unsupported/,
  );
  assert.throws(
    () => loadFileScanner(storage, { CLAMAV_HOST: 'clamd.internal' }),
    /unsupported/,
  );
  assert.throws(
    () => loadFileScanner(storage, { FILE_SCANNER_PROVIDER: 'clamav' }),
    /incomplete/,
  );
  assert.throws(
    () =>
      loadFileScanner(undefined, {
        FILE_SCANNER_PROVIDER: 'clamav',
        CLAMAV_HOST: 'clamd.internal',
      }),
    /storage/,
  );
  assert.throws(
    () =>
      loadFileScanner(storage, {
        FILE_SCANNER_PROVIDER: 'clamav',
        CLAMAV_HOST: 'clamd.internal',
        CLAMAV_PORT: '99999',
      }),
    /invalid/,
  );
  assert.ok(
    loadFileScanner(storage, {
      FILE_SCANNER_PROVIDER: 'clamav',
      CLAMAV_HOST: 'clamd.internal',
    }),
  );
});

void test('a switched-off scanner accepts files and says they were not scanned', async () => {
  const object = declare(Buffer.from('not looked at'));
  const clamav = {
    FILE_SCANNER_PROVIDER: 'clamav',
    CLAMAV_HOST: 'clamd.internal',
  };
  for (const settings of [{}, clamav]) {
    const scanner = loadFileScanner(storage, {
      ...settings,
      FILE_SCANNER_SKIP: '1',
    });
    assert.ok(scanner?.skips);
    const decision = await requireCleanObject(scanner, object);
    assert.equal(decision.provider, 'skipped');
    assert.equal(decision.verdict, 'skipped');
    assert.match(decision.reference, /^Not scanned: /);
  }
  const on = loadFileScanner(storage, { ...clamav, FILE_SCANNER_SKIP: '0' });
  assert.ok(on && !on.skips);
  assert.equal(loadFileScanner(storage, { FILE_SCANNER_SKIP: '0' }), undefined);
  assert.throws(
    () => loadFileScanner(storage, { FILE_SCANNER_SKIP: 'yes' }),
    /must be 0 or 1/,
  );
  // Only the switched-off scanner may skip; a real one that does is refused.
  await assert.rejects(
    requireCleanObject(
      {
        scan: () =>
          Promise.resolve({
            provider: 'clamav',
            reference: 'x',
            sha256: object.sha256,
            verdict: 'skipped',
          }),
      },
      object,
    ),
  );
});
