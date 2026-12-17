import test from 'node:test';
import assert from 'node:assert/strict';
import {
  brandColors,
  contrastRatio,
} from '../bundle/reference/brand-colors.mjs';
import { resolveFontStacks } from '../bundle/reference/brand-typography.mjs';
import { responsiveCss } from '../bundle/reference/responsive.mjs';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { renderPage } from '../bundle/reference/render.mjs';

test('every brand preserves accent and derives contrast-safe functional colors', () => {
  for (const brand of loadReferenceRegistry().listBrands()) {
    const c = brandColors(brand);
    assert.equal(c.accent, brand.colors.accent.toLowerCase());
    for (const [fg, bg, min] of [
      ['ink', 'canvas', 4.5],
      ['muted', 'canvas', 4.5],
      ['link', 'canvas', 4.5],
      ['accentInk', 'accent', 4.5],
      ['focus', 'canvas', 3],
      ['controlBorder', 'canvas', 3],
    ]) {
      assert.ok(contrastRatio(c[fg], c[bg]) >= min, brand.id + ' ' + fg);
    }
  }
});

test('color input is bounded and dark custom palettes remain legible', () => {
  const c = brandColors({
    colors: { canvas: '#222', ink: '#333', accent: '#444', muted: '#555' },
  });
  assert.ok(contrastRatio(c.ink, c.canvas) >= 4.5);
  for (const accent of ['red', '#fff;display:none', '</style>', 'url(test)'])
    assert.throws(() => brandColors({ colors: { accent } }));
  const skin = { fonts: ['Inter', 'Inter'] };
  assert.deepEqual(
    resolveFontStacks(skin, { typography: 'constructor' }),
    skin.fonts,
  );
});

test('shared visual CSS is not keyed by pack identity', () => {
  assert.doesNotMatch(responsiveCss(), /[.]wt-pack-/);
  assert.match(responsiveCss(), /overflow-x:auto/);
});

test('every product pack renders at six viewport widths with a focusable skip target', () => {
  const registry = loadReferenceRegistry();
  for (const pack of registry.listPacks().filter((p) => !p.acceptanceOnly)) {
    for (const viewport of [320, 390, 768, 1024, 1280, 1440]) {
      const html = renderPage({
        pack,
        brand: registry.getBrand('community'),
        website: registry.getWebsite('shcu-demo'),
        pageId: 'home',
        viewport,
        registry,
      }).html;
      assert.match(html, /id="main" tabindex="-1"/);
      assert.match(html, /prefers-reduced-motion/);
    }
  }
});
