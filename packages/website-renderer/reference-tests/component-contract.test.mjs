import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loadReferenceRegistry,
  discoverMatrix,
} from '../bundle/reference/registry.mjs';
import { renderPage } from '../bundle/reference/render.mjs';
import { validateReferenceRegistry } from '../bundle/reference/validate-registry.mjs';
import { validateRenderedShell } from '../bundle/reference/validate-rendered-shell.mjs';
import {
  componentDefinitions,
  validateComponentNode,
} from '../bundle/reference/component-contract.mjs';

test('catalog lists exact governed variants', () => {
  const reg = loadReferenceRegistry();
  assert.deepEqual([...reg.index.components.values()], componentDefinitions());
  assert.ok(
    componentDefinitions().length >
      new Set(componentDefinitions().map((x) => x.component)).size,
  );
  reg.index.components.delete('hero/atlas');
  assert.equal(validateReferenceRegistry(reg).status, 'failed');
});
test('unimplemented variants and malformed composition nodes fail at validation and execution', () => {
  const invalid = [
    { component: 'hero', variant: 'arbitrary-css' },
    { component: 'constructor' },
    { component: 'page-intro', variant: 'default', children: 'bad' },
    { component: 'page-intro', variant: 'default', repeat: 'all' },
    { component: 'hero', variant: 'atlas', style: 'arbitrary' },
    { component: 'composition-ref', ref: '../bad' },
    null,
  ];
  for (const node of invalid) {
    assert.ok(validateComponentNode(node).length);
    const reg = loadReferenceRegistry(),
      pack = reg.getPack('atlas'),
      website = reg.getWebsite('shcu-demo'),
      brand = reg.getBrand('community');
    const original = reg.getComposition(pack.patterns.home);
    reg.index.compositions.set(original.id, {
      ...original,
      regions: [
        ...original.regions,
        { id: 'negative-test', components: [node] },
      ],
    });
    assert.equal(validateReferenceRegistry(reg).status, 'failed');
    assert.throws(() =>
      renderPage({
        pack,
        website,
        brand,
        pageId: 'home',
        registry: reg,
        linkMode: 'static',
      }),
    );
  }
});
test('new product identity and unfamiliar intent/composition use data alone', () => {
  const registry = loadReferenceRegistry(),
    base = registry.getPack('atlas'),
    brand = registry.getBrand('community'),
    original = registry.getWebsite('shcu-demo');
  const before = registry.listPacks().filter((p) => !p.acceptanceOnly).length;
  const snippet = {
    id: 'new-review-snippet',
    regions: [
      {
        id: 'links',
        components: [{ component: 'link-rail', variant: 'contextual' }],
      },
    ],
  };
  const composition = {
    id: 'new-review-composition',
    regions: [
      {
        id: 'masthead',
        components: [{ component: 'masthead', variant: 'auto' }],
      },
      {
        id: 'body',
        components: [
          { component: 'page-intro', variant: 'default' },
          { component: 'composition-ref', ref: snippet.id },
        ],
      },
      { id: 'footer', components: [{ component: 'footer', variant: 'auto' }] },
    ],
  };
  registry.index.compositions.set(snippet.id, snippet);
  registry.index.compositions.set(composition.id, composition);
  const pack = {
    ...base,
    id: 'new-review-product',
    patterns: { ...base.patterns, 'unfamiliar-intent': composition.id },
  };
  registry.index.packs.set(pack.id, pack);
  const page = {
    id: 'new-review-page',
    intent: 'unfamiliar-intent',
    title: 'New & useful page',
    items: [],
    compositionId: composition.id,
  };
  const website = { ...original, pages: [...original.pages, page] };
  registry.index.websites.set(website.id, website);
  const args = {
    pack,
    website,
    brand,
    pageId: page.id,
    registry,
    linkMode: 'static',
  };
  const first = renderPage(args);
  assert.equal(
    registry.listPacks().filter((p) => !p.acceptanceOnly).length,
    before + 1,
  );
  assert.equal(validateReferenceRegistry(registry).status, 'passed');
  assert.ok(
    discoverMatrix(registry).some(
      (r) => r.packId === pack.id && r.pageId === page.id && r.compatible,
    ),
  );
  assert.equal(first.compositionId, composition.id);
  assert.match(first.html, /New &amp; useful page/);
  assert.match(first.html, /wt-link-rail/);
  assert.equal(validateRenderedShell(first.html).status, 'passed');
  registry.index.compositions.set(composition.id, {
    ...composition,
    regions: composition.regions.map((r) =>
      r.id === 'body' ? { ...r, components: r.components.slice(0, 1) } : r,
    ),
  });
  const second = renderPage(args);
  assert.notEqual(first.html, second.html);
  assert.doesNotMatch(
    second.html.match(/<main\b[\s\S]*?<\/main>/)[0],
    /class="wt-link-rail"/,
  );
  registry.index.packs.delete(pack.id);
  assert.equal(
    registry.listPacks().filter((p) => !p.acceptanceOnly).length,
    before,
  );
});
