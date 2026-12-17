import { URL } from 'node:url';
import { Buffer } from 'node:buffer';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import {
  loadMediaLibrary,
  mediaHtml,
  validateMediaBindings,
} from '../bundle/reference/media.mjs';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { renderPage } from '../bundle/reference/render.mjs';

test('inventory bytes and all bindings validate', () => {
  const reg = loadReferenceRegistry();
  assert.ok(reg.mediaLibrary.assets.size > 0);
  assert.deepEqual(
    validateMediaBindings(reg.mediaLibrary, reg.listWebsites()),
    [],
  );
  for (const asset of reg.mediaLibrary.assets.values()) {
    assert.match(asset.src, /^data:image\/(?:svg\+xml|webp|jpeg);base64,/);
    assert.ok(asset.alt && asset.creator && asset.permission);
  }
});
test('missing media is omitted; page binding wins over item binding', () => {
  const reg = loadReferenceRegistry();
  const ctx = {
    mediaLibrary: reg.mediaLibrary,
    website: reg.getWebsite('shcu-demo'),
    page: { id: 'home' },
  };
  assert.match(
    mediaHtml(ctx, 'hero', { id: 'c1' }),
    /AI-generated illustration of smiling adult learners/,
  );
  assert.match(mediaHtml(ctx, 'hero', { id: 'c1' }, { page: false }), /laptop/);
  assert.equal(
    mediaHtml(
      { ...ctx, website: reg.getWebsite('independent-instructor') },
      'hero',
    ),
    '',
  );
});
test('hash mismatch, active SVG and invalid binding role fail closed', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'wt-media-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'assets', 'illustrations'), { recursive: true });
  const source = JSON.parse(
    readFileSync(
      new URL('../bundle/assets/inventory.json', import.meta.url),
      'utf8',
    ),
  );
  const original = source.assets[0];
  const body = readFileSync(
    new URL('../bundle/' + original.path, import.meta.url),
  );
  const target = join(root, original.path);
  writeFileSync(target, body);
  const inv = { ...source, assets: [original], bindings: [] };
  assert.equal(loadMediaLibrary(root, inv).assets.size, 1);
  assert.throws(
    () =>
      loadMediaLibrary(root, {
        ...inv,
        assets: [{ ...original, sha256: '0'.repeat(64) }],
      }),
    /digest mismatch/,
  );
  const active =
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
  writeFileSync(target, active);
  assert.throws(
    () =>
      loadMediaLibrary(root, {
        ...inv,
        assets: [
          {
            ...original,
            bytes: Buffer.byteLength(active),
            sha256: createHash('sha256').update(active).digest('hex'),
          },
        ],
      }),
    /Unsafe vector/,
  );
  writeFileSync(target, body);
  assert.throws(
    () =>
      loadMediaLibrary(root, {
        ...inv,
        bindings: [
          {
            website: 'shcu-demo',
            page: 'home',
            role: 'portrait',
            asset: original.id,
          },
        ],
      }),
    /Invalid asset binding/,
  );
});
test('rich and media-free fixtures render across all discovered product packs', () => {
  const reg = loadReferenceRegistry(),
    brand = reg.listBrands()[0];
  for (const pack of reg.listPacks().filter((p) => !p.acceptanceOnly)) {
    const rich = renderPage({
      pack,
      brand,
      website: reg.getWebsite('shcu-demo'),
      pageId: 'learn',
      registry: reg,
    }).html;
    assert.match(rich, /data:image\/svg\+xml;base64,/);
    const poor = renderPage({
      pack,
      brand,
      website: reg.getWebsite('independent-instructor'),
      pageId: 'classes',
      registry: reg,
    }).html;
    assert.doesNotMatch(poor, /data:image\/svg\+xml;base64,/);
    assert.doesNotMatch(poor, /<figure>\s*<\/figure>/);
  }
});
