import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifiedArtifactBytes } from '../src/lib/artifact-download.js';

void test('artifact bytes must match the server checksum', async () => {
  const artifact = {
    contentBase64: 'YWJj',
    contentType: 'text/plain',
    filename: 'record.txt',
    sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  };
  assert.deepEqual(
    await verifiedArtifactBytes(artifact),
    new Uint8Array([97, 98, 99]),
  );
  await assert.rejects(
    verifiedArtifactBytes({ ...artifact, contentBase64: 'YWJk' }),
    /integrity check failed/,
  );
});
