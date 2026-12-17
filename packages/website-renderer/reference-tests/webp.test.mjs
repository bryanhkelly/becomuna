import { URL } from 'node:url';
import { Buffer } from 'node:buffer';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectWebp } from '../bundle/reference/webp.mjs';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { renderPage } from '../bundle/reference/render.mjs';

const bytes = readFileSync(
  new URL(
    '../bundle/assets/photography/shcu-adult-learning.webp',
    import.meta.url,
  ),
);
test('owner artwork has normalized single-frame container and matching dimensions', () => {
  assert.deepEqual(inspectWebp(bytes), { width: 1092, height: 519 });
  const wrong = Buffer.from(bytes);
  wrong.write('EXIF', 12);
  for (const candidate of [
    bytes.subarray(0, -1),
    Buffer.concat([bytes, Buffer.from([0])]),
    wrong,
  ])
    assert.throws(() => inspectWebp(candidate), /WebP/);
});
test('photo is used only by media-bearing SHCU home variants', () => {
  const registry = loadReferenceRegistry(),
    brand = registry.listBrands()[0],
    site = registry.getWebsite('shcu-demo');
  let photoHomes = 0;
  for (const pack of registry.listPacks().filter((p) => !p.acceptanceOnly)) {
    const html = renderPage({
      pack,
      brand,
      website: site,
      pageId: 'home',
      registry,
    }).html;
    if (html.includes('data:image/webp;base64,')) {
      photoHomes++;
      assert.match(html, /AI-generated illustration of smiling adult learners/);
    }
    const other = renderPage({
      pack,
      brand,
      website: registry.getWebsite('cedar'),
      pageId: 'home',
      registry,
    }).html;
    assert.doesNotMatch(other, /data:image\/webp;base64,/);
  }
  assert.ok(
    photoHomes > 0 &&
      photoHomes < registry.listPacks().filter((p) => !p.acceptanceOnly).length,
  );
});
