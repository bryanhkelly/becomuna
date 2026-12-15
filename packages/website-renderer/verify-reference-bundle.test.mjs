import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { verifyReferenceBundle } from './verify-reference-bundle.mjs';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

function fixture(run) {
  const root = mkdtempSync(join(tmpdir(), 'reference-consumer-'));
  const manifestPath = 'releases/candidate/reference-1.6.0/manifest.json';
  const files = {
    'contracts/reference-contract.json': JSON.stringify({
      version: 'reference-1.1.0',
      renderer: { module: 'reference/render.mjs', version: '1.6.0' },
    }),
    'reference/render.mjs': 'export const renderPage = () => "fixture";',
    'registry/manifest.json': JSON.stringify({
      contractVersion: 'reference-1.1.0',
      rendererVersion: '1.6.0',
    }),
  };
  try {
    const inventory = Object.entries(files).map(([path, content]) => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
      return {
        path,
        sha256: digest(content),
        bytes: Buffer.byteLength(content),
      };
    });
    const manifest = {
      format: 'website-templates-reference-release/v2',
      version: 'reference-1.6.0',
      rendererVersion: '1.6.0',
      contractVersion: 'reference-1.1.0',
      inventory,
      inventoryDigest: digest(JSON.stringify(inventory)),
      rendererDigest: digest(
        JSON.stringify(
          inventory.filter((item) => item.path.startsWith('reference/')),
        ),
      ),
    };
    mkdirSync(dirname(join(root, manifestPath)), { recursive: true });
    const raw = JSON.stringify(manifest);
    writeFileSync(join(root, manifestPath), raw);
    run(root, manifestPath, digest(raw));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('consumer validates a pinned isolated reference release without installing it', () => {
  fixture((root, path, pin) => {
    const result = verifyReferenceBundle(root, path, pin);
    assert.equal(result.manifest.version, 'reference-1.6.0');
    assert.equal(result.manifestSha256, pin);
    assert.equal(result.rendererEntry, join(root, 'reference/render.mjs'));
    assert.throws(
      () => verifyReferenceBundle(root, path, 'a'.repeat(64)),
      /digest mismatch/,
    );
    writeFileSync(join(root, 'reference/render.mjs'), 'tampered');
    assert.throws(
      () => verifyReferenceBundle(root, path, pin),
      /file digest mismatch/,
    );
  });
});

test('consumer rejects unmanifested executable files and symlinks', () => {
  fixture((root, path, pin) => {
    const extra = join(root, 'reference/extra.mjs');
    writeFileSync(extra, 'export const extra = true;');
    assert.throws(
      () => verifyReferenceBundle(root, path, pin),
      /Unexpected reference file/,
    );
    rmSync(extra);
    const original = join(root, 'reference/render.mjs');
    rmSync(original);
    symlinkSync(join(root, 'registry/manifest.json'), original);
    assert.throws(() => verifyReferenceBundle(root, path, pin), /symlink/);
  });
});
