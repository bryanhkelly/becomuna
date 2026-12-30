import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bindWebsiteSearch,
  searchWebsite,
} from '../bundle/reference/search-layouts.mjs';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { renderPage } from '../bundle/reference/render.mjs';

const registry = loadReferenceRegistry();
const original = registry.getWebsite('shcu-demo');
const page = original.pages.find((page) => page.intent === 'search');
const pack = registry.getPack('heritage');
const brand = registry.getBrand('collegiate');

test('server search finds matching content beyond the presentation limit and never invents destinations', () => {
  const items = Array.from({ length: 70 }, (_, i) => ({
    id: 'search-item-' + i,
    kind: 'class',
    title: i === 69 ? 'Unique late program' : 'Ordinary program ' + i,
  }));
  const website = {
    ...original,
    items: [...original.items, ...items],
    pages: original.pages.map((p) =>
      p.id === 'home'
        ? { ...p, items: [...(p.items ?? []), ...items.map((i) => i.id)] }
        : p,
    ),
  };
  const results = searchWebsite(website, 'unique late');
  assert.ok(
    results.items.some(
      (item) => item.title === 'Unique late program' && item.pageId === 'home',
    ),
  );
  assert.equal(results.total, 1);
  assert.throws(
    () => searchWebsite(website, 'x'.repeat(161)),
    /Invalid website search query/,
  );
});

test('bound search exposes a GET form with a governed local action and server-rendered matches', () => {
  const result = renderPage({
    pack,
    brand,
    website: original,
    pageId: page.id,
    registry,
    linkMode: 'static',
    searchBinding: { query: 'zzzznoresult', action: '/public/site/search' },
  });
  assert.match(result.html, /method="get" action="\/public\/site\/search"/);
  assert.match(result.html, /name="q"/);
  assert.match(result.html, /No matching pages or resources/);
  assert.doesNotMatch(result.html, /synthetic site content/);
  assert.throws(
    () =>
      bindWebsiteSearch(original, page, { query: 'x', action: '//evil.test' }),
    /Invalid website search binding/,
  );
  assert.throws(
    () => bindWebsiteSearch(original, page, { query: 'x', action: '/a/../x' }),
    /Invalid website search binding/,
  );
});

test('host mode delivers one page, safe cross-page links, and host-bound search without demo scripts or fonts', () => {
  const result = renderPage({
    pack,
    brand,
    website: original,
    pageId: page.id,
    registry,
    linkMode: 'host',
    pageBase: '/sites/shcu/pages',
    searchQuery: 'zzzznoresult',
  });
  assert.match(
    result.html,
    new RegExp('action="/sites/shcu/pages/' + page.id + '"'),
  );
  assert.match(result.html, /href="\/sites\/shcu\/pages\/home"/);
  assert.doesNotMatch(
    result.html,
    /<script|fonts\.googleapis\.com|synthetic site content/,
  );
  assert.equal((result.html.match(/<main /g) ?? []).length, 1);
  for (const pageBase of [
    '//bad.test',
    '/sites/../bad',
    '/sites/%2e%2e/bad',
    'https://bad.test',
    '/sites?q=bad',
  ])
    assert.throws(
      () =>
        renderPage({
          pack,
          brand,
          website: original,
          pageId: page.id,
          registry,
          linkMode: 'host',
          pageBase,
        }),
      /Invalid host page base/,
    );
});

test('same title does not collapse separate offering records', () => {
  const website = {
    id: 'test',
    name: 'Test',
    pages: [
      {
        id: 'programs',
        intent: 'collection',
        title: 'Programs',
        items: ['a', 'b'],
      },
    ],
    items: [
      {
        id: 'a',
        kind: 'program',
        title: 'Leadership',
        summary: 'Intro section',
      },
      {
        id: 'b',
        kind: 'program',
        title: 'Leadership',
        summary: 'Advanced section',
      },
    ],
  };
  const results = searchWebsite(website, 'Leadership');
  assert.equal(results.total, 2);
  assert.deepEqual(
    results.items.map((item) => item.recordId),
    ['a', 'b'],
  );
});

test('host canonical metadata is derived from the trusted origin and page path', () => {
  const result = renderPage({
    pack,
    brand,
    website: original,
    pageId: page.id,
    registry,
    linkMode: 'host',
    pageBase: '/sites/shcu/pages',
    hostOrigin: 'https://school.example',
  });
  assert.match(
    result.html,
    new RegExp(
      'rel="canonical" href="https://school.example/sites/shcu/pages/' +
        page.id +
        '"',
    ),
  );
  assert.throws(
    () =>
      renderPage({
        pack,
        brand,
        website: original,
        pageId: page.id,
        registry,
        linkMode: 'host',
        pageBase: '/site',
        hostOrigin: 'https://school.example/private',
      }),
    /Invalid canonical origin/,
  );
});
