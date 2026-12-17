import test from 'node:test';
import assert from 'node:assert/strict';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { renderPage } from '../bundle/reference/render.mjs';
import { validateRenderedShell } from '../bundle/reference/validate-rendered-shell.mjs';

test('every product pack home page passes rendered shell checks', () => {
  const reg = loadReferenceRegistry();
  const website = reg.getWebsite('shcu-demo');
  const brand = reg.getBrand('community');
  for (const pack of reg.listPacks()) {
    if (pack.acceptanceOnly) continue;
    const { html } = renderPage({
      pack,
      brand,
      website,
      pageId: 'home',
      registry: reg,
    });
    const v = validateRenderedShell(html, { label: pack.id });
    assert.equal(v.status, 'passed', v.errors.join('; '));
  }
});
