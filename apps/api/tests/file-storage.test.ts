import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { savedFileName } from '../src/foundation/file-names.js';
import {
  createR2Storage,
  type StoredObject,
} from '../src/modules/files/storage.js';
import { readVerifiedJson } from '../src/modules/files/verified-json.js';

const credentials = {
  accountId: 'a'.repeat(32),
  bucket: 'private-fixtures',
  accessKeyId: 'test-key',
  secretAccessKey: 'test-secret',
  namespace: 'isolated-test',
};
const bytes = Buffer.from('synthetic document');
const object: StoredObject = {
  organizationId: '10000000-0000-4000-8000-000000000001',
  assetId: '20000000-0000-4000-8000-000000000001',
  contentType: 'application/pdf',
  size: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
};
const clock = () => new Date('2026-12-04T00:00:00Z');

void test('private upload signs only a canonical scoped key and conditional PUT', () => {
  const storage = createR2Storage(credentials, fetch, clock);
  const upload = storage.createUpload(object);
  const url = new URL(upload.url);
  assert.equal(
    url.pathname,
    `/private-fixtures/isolated-test/assets/${object.organizationId}/${object.assetId}`,
  );
  const host = `${credentials.accountId}.r2.cloudflarestorage.com`;
  assert.equal(url.hostname, host);
  assert.equal(
    url.searchParams.get('X-Amz-SignedHeaders'),
    'content-type;host;if-none-match',
  );
  assert.equal(url.searchParams.get('X-Amz-Date'), '20261204T000000Z');
  assert.equal(url.searchParams.get('X-Amz-Expires'), '180');
  assert.match(url.searchParams.get('X-Amz-Signature')!, /^[0-9a-f]{64}$/);
  assert.equal(upload.headers['If-None-Match'], '*');
  assert.equal(upload.headers['Content-Type'], object.contentType);
  assert.ok(!upload.url.includes(credentials.secretAccessKey));
  assert.notEqual(upload.url, storage.createDownload(object));
});

void test('rejects arbitrary paths, invalid metadata and excessive expiry', () => {
  const storage = createR2Storage(credentials, fetch, clock);
  for (const invalid of [
    { ...object, assetId: '../private' },
    { ...object, organizationId: 'another-tenant' },
    { ...object, contentType: 'text/plain\r\nx-injected: yes' },
    { ...object, size: 0 },
    { ...object, size: 101 * 1024 * 1024 },
    { ...object, sha256: 'invalid' },
  ]) {
    assert.throws(
      () => storage.createUpload(invalid),
      /Invalid file declaration/,
    );
  }
  assert.throws(() => storage.createDownload(object, 901), /lifetime/);
  const invalidConfig = { ...credentials, namespace: '../production' };
  assert.throws(() => createR2Storage(invalidConfig));
});

function objectResponse(
  body: Buffer,
  overrides: Record<string, string> = {},
  status = 200,
): Response {
  return new Response(new Uint8Array(body), {
    status,
    headers: {
      'Content-Length': String(object.size),
      'Content-Type': object.contentType,
      ...overrides,
    },
  });
}

void test('verification streams the actual object and checks size and SHA-256', async () => {
  const storage = createR2Storage(
    credentials,
    (input, options) => {
      assert.equal(options?.method, 'GET');
      assert.equal(options?.redirect, 'error');
      assert.equal(typeof input, 'string');
      if (typeof input !== 'string') throw new Error('Expected URL string');
      const url = new URL(input);
      assert.equal(url.searchParams.get('X-Amz-SignedHeaders'), 'host');
      return Promise.resolve(objectResponse(bytes));
    },
    clock,
  );
  await storage.verifyUpload(object);
});

void test('a JSON file verifies at storage that compresses for whoever accepts it', async () => {
  const json = Buffer.from(JSON.stringify({ lessons: 'abc '.repeat(900) }));
  const stored = {
    ...object,
    contentType: 'application/json',
    size: json.length,
    sha256: createHash('sha256').update(json).digest('hex'),
  };
  const server = createServer((request, response) => {
    response.setHeader('Content-Type', 'application/json');
    if (/gzip/.test(request.headers['accept-encoding'] ?? '')) {
      response.setHeader('Content-Encoding', 'gzip');
      response.end(gzipSync(json));
    } else {
      response.setHeader('Content-Length', json.length);
      response.end(json);
    }
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const compressed = await fetch(address);
    assert.equal(compressed.headers.get('content-encoding'), 'gzip');
    await compressed.body?.cancel();
    const storage = createR2Storage(
      credentials,
      (_input, options) => fetch(address, options),
      clock,
    );
    await storage.verifyUpload(stored);
    const read = await readVerifiedJson(storage, stored, (_input, options) =>
      fetch(address, options),
    );
    assert.deepEqual(read, JSON.parse(json.toString()));
  } finally {
    server.close();
  }
});

void test('missing, truncated, oversized and modified objects never verify', async () => {
  const changed = Buffer.from(bytes);
  changed[0] = 0;
  for (const response of [
    objectResponse(bytes, {}, 404),
    objectResponse(bytes, { 'Content-Type': 'text/plain' }),
    objectResponse(bytes, { 'Content-Length': '1' }),
    objectResponse(bytes, { 'Content-Encoding': 'gzip' }),
    objectResponse(bytes.subarray(0, -1)),
    objectResponse(Buffer.concat([bytes, bytes])),
    objectResponse(changed),
  ]) {
    const request = () => Promise.resolve(response);
    const storage = createR2Storage(credentials, request, clock);
    await assert.rejects(storage.verifyUpload(object), /Storage object/);
  }
});

void test('internal cleanup verifies absence after provider deletion', async () => {
  const methods: string[] = [];
  const storage = createR2Storage(
    credentials,
    (input, options) => {
      assert.equal(typeof input, 'string');
      if (typeof input !== 'string') throw new Error('Expected URL string');
      const url = new URL(input);
      assert.ok(url.pathname.endsWith(object.assetId));
      methods.push(options?.method ?? '');
      const status = options?.method === 'DELETE' ? 204 : 404;
      return Promise.resolve(new Response(null, { status }));
    },
    clock,
  );
  await storage.deleteAbandonedObject(object);
  assert.deepEqual(methods, ['DELETE', 'HEAD']);
});

void test('cleanup never treats forbidden or surviving objects as absent', async () => {
  const forbidden = createR2Storage(
    credentials,
    () => Promise.resolve(new Response(null, { status: 403 })),
    clock,
  );
  await assert.rejects(forbidden.deleteAbandonedObject(object), /deletion/);
  const surviving = createR2Storage(
    credentials,
    (_input, options) => {
      const status = options?.method === 'DELETE' ? 204 : 200;
      return Promise.resolve(new Response(null, { status }));
    },
    clock,
  );
  await assert.rejects(surviving.deleteAbandonedObject(object), /absence/);
});

void test('a saved copy keeps its name, and the signature covers it', () => {
  const storage = createR2Storage(credentials, fetch, clock);
  const named = new URL(storage.createDownload(object, 60, 'año "1";x.pdf'));
  assert.equal(
    named.searchParams.get('response-content-disposition'),
    "inline; filename*=UTF-8''a%C3%B1o%20%221%22%3Bx.pdf",
  );
  const plain = new URL(storage.createDownload(object, 60));
  assert.equal(plain.searchParams.get('response-content-disposition'), null);
  assert.notEqual(
    named.searchParams.get('X-Amz-Signature'),
    plain.searchParams.get('X-Amz-Signature'),
  );
  assert.equal(savedFileName('application/pdf', 'a/b\n.pdf'), 'a b .pdf');
  assert.equal(savedFileName('application/pdf', null), 'document.pdf');
  assert.equal(savedFileName('application/x-odd', '  '), 'document');
});
