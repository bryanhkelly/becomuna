import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loadReferenceRegistry,
  renderPage,
  validateWebsiteSpec,
  WEBSITE_LIMITS,
} from '../bundle/reference/index.mjs';

test('renderer rejects malformed authored data before traversing it', () => {
  const registry = loadReferenceRegistry(),
    website = registry.getWebsite('shcu-demo'),
    pack = registry.getPack('atlas'),
    brand = registry.getBrand('community');
  const args = {
    website,
    pack,
    brand,
    pageId: 'home',
    registry,
    linkMode: 'static',
  };
  const bad = { ...website, nav: [{ id: 'missing' }] };
  assert.throws(
    () => renderPage({ ...args, website: bad }),
    /Invalid website specification/,
  );
  assert.throws(
    () => renderPage({ ...args, linkMode: 'invalid' }),
    /Invalid link mode/,
  );
  const depth = { id: 'home' };
  let current = depth;
  for (let i = 0; i < WEBSITE_LIMITS.navigationDepth + 1; i++) {
    current.children = [{ id: 'home' }];
    current = current.children[0];
  }
  assert.equal(
    validateWebsiteSpec({ ...website, nav: [depth] }).status,
    'failed',
  );
  const large = {
    ...website,
    items: Array.from({ length: WEBSITE_LIMITS.items + 1 }, (_, i) => ({
      id: 'extra-' + i,
      kind: 'class',
      title: 'Extra',
    })),
  };
  assert.equal(validateWebsiteSpec(large).status, 'failed');
  const authored = {
    ...website,
    name: 'Authored <community>',
    pages: website.pages.map((p) =>
      p.id === 'home' ? { ...p, title: 'Welcome & learn' } : p,
    ),
  };
  assert.match(
    renderPage({ ...args, website: authored }).html,
    /Welcome &amp; learn/,
  );
});
