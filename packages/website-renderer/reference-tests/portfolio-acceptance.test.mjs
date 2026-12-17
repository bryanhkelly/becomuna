import test from 'node:test';
import assert from 'node:assert/strict';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { renderPage } from '../bundle/reference/render.mjs';
import { validateRenderedShell } from '../bundle/reference/validate-rendered-shell.mjs';
import { hasSearchSection } from '../bundle/reference/search-layouts.mjs';

test('all product pack and canonical site pages have exactly one primary heading and unique IDs', () => {
  const registry = loadReferenceRegistry();
  for (const brand of registry.listBrands())
    for (const pack of registry.listPacks().filter((p) => !p.acceptanceOnly)) {
      for (const website of registry.listWebsites())
        for (const page of website.pages) {
          const label =
            pack.id + '/' + website.id + '/' + page.id + '/' + brand.id;
          const html = renderPage({
            pack,
            brand,
            website,
            pageId: page.id,
            registry,
            linkMode: 'static',
          }).html;
          const result = validateRenderedShell(html, { label });
          assert.equal(result.status, 'passed', result.errors.join('\n'));
          if (
            page.intent === 'search' &&
            !hasSearchSection({ website, page })
          ) {
            assert.match(html, /data-scope="site"/, label);
            assert.doesNotMatch(html, /data-wt-scope="section"/, label);
          }
        }
    }
});
test('a real section remains available when it has searchable records', () => {
  const registry = loadReferenceRegistry(),
    pack = registry.getPack('atlas'),
    brand = registry.getBrand('community');
  const original = registry.getWebsite('shcu-demo');
  const page = original.pages.find((p) => p.intent === 'search');
  const website = {
    ...original,
    pages: original.pages.map((p) =>
      p.id === page.id ? { ...p, items: ['c1'] } : p,
    ),
  };
  const html = renderPage({
    pack,
    brand,
    website,
    pageId: page.id,
    registry,
    linkMode: 'static',
  }).html;
  assert.match(html, /data-scope="section"/);
  assert.match(html, /data-wt-scope="section"/);
});
