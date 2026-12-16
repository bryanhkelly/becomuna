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
import { rehearseReferenceBundle } from './rehearse-reference-bundle.mjs';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function fixture(run) {
  const root = mkdtempSync(join(tmpdir(), 'reference-consumer-'));
  const manifestPath = 'releases/candidate/reference-1.6.0/manifest.json';
  const files = {
    'contracts/reference-contract.json': JSON.stringify({
      version: 'reference-1.1.0',
      renderer: { module: 'reference/render.mjs', version: '1.6.0' },
    }),
    'reference/links.mjs':
      "export const staticPageFile = id => id + '.html';",
    'reference/registry.mjs': `export const loadReferenceRegistry = () => ({
      listPacks: () => [{id: 'pack-a'}, {id: 'pack-b'}],
      getWebsite: () => ({id: 'shcu-demo', pages: [{id: 'home'}]}),
      getBrand: () => ({id: 'community'}),
    });`,
    'reference/render.mjs': `export const renderPage = ({pageId}) => ({
      html: '<h1>' + pageId + '</h1>',
      compositionId: 'composition',
      budget: {errors: []},
    });`,
    'reference/validate-registry.mjs':
      "export const validateReferenceRegistry = () => ({status: 'passed'});",
    'reference/validate-rendered-shell.mjs': `export const validateRenderedShell = (html) => ({
      status: html.includes('broken') ? 'failed' : 'passed',
      errors: html.includes('broken') ? ['Broken shell'] : [],
    });`,
    'reference/validate-website.mjs':
      'export const requireWebsiteSpec = website => website;',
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
      registryCounts: { productPacks: 2 },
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
    await run(root, manifestPath, digest(raw), manifest);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('consumer validates a pinned isolated reference release without installing it', async () => {
  await fixture((root, path, pin) => {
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

test('consumer rejects unmanifested executable files and symlinks', async () => {
  await fixture((root, path, pin) => {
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

test('authored rehearsal preserves the upstream baseline and checks every pack and page', async () => {
  await fixture(async (root, manifestPath, manifestSha256, manifest) => {
    const baseline = {
      status: 'passed',
      release: manifest.version,
      manifestSha256,
      inventoryDigest: manifest.inventoryDigest,
      rendererDigest: manifest.rendererDigest,
      productPackCount: 2,
      fixture: 'shcu-demo',
      cases: ['pack-a', 'pack-b'].flatMap((packId) =>
        [320, 1280].map((viewport) => ({
          packId,
          pageId: 'home',
          viewport,
          compositionId: 'composition',
          htmlSha256: digest('<h1>home</h1>'),
        })),
      ),
      productionApproved: false,
    };
    const options = {
      root,
      manifestPath,
      manifestSha256,
      upstreamEvidence: baseline,
    };
    assert.deepEqual(await rehearseReferenceBundle(options), baseline);
    const authored = {
      website: {
        id: 'authored',
        pages: [{ id: 'home' }, { id: 'detail' }, { id: 'broken' }],
      },
      brand: { id: 'brand' },
    };
    const result = await rehearseReferenceBundle({ ...options, authored });
    assert.equal(result.authored.status, 'failed');
    assert.equal(result.authored.cases.length, 8);
    assert.equal(result.authored.failures.length, 4);
    assert.equal(result.authored.productionApproved, false);
    assert.equal(
      result.authored.websiteSha256,
      digest(JSON.stringify(authored.website)),
    );
    await assert.rejects(
      rehearseReferenceBundle({
        ...options,
        authored,
        upstreamEvidence: { ...baseline, cases: [] },
      }),
    );
  });
});
