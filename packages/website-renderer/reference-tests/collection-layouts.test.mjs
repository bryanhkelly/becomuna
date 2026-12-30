import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  itemCollection,
  renderComponent,
} from '../bundle/reference/render-components.mjs';
import { LIMITS } from '../bundle/reference/limits.mjs';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { createPageLinker } from '../bundle/reference/links.mjs';

const registry = loadReferenceRegistry();
const pack = registry.listPacks().find((p) => !p.acceptanceOnly);
const base = { id: 'test-site', items: [], pages: [] };
const primary = {
  id: 'lesson',
  kind: 'class',
  title: 'Learn & practice',
  summary: '  A real description  ',
  durationMinutes: 90,
};
const second = { id: 'person', kind: 'person', title: 'Example Person' };
const detail = {
  id: 'lesson-detail',
  intent: 'detail',
  title: 'Lesson',
  items: ['lesson'],
};
function render(
  variant,
  items,
  page = { id: 'collection', title: 'Explore', items: items.map((i) => i.id) },
) {
  const website = {
    ...base,
    items,
    pages: [page, ...(page.id === detail.id ? [] : [detail])],
  };
  return itemCollection(
    variant,
    {},
    {
      website,
      page,
      pack,
      pageHref: createPageLinker({ website, mode: 'static' }),
    },
  );
}
test('every collection variant preserves authored metadata and valid destination links', () => {
  for (const variant of [
    'default',
    'cinematic',
    'compact',
    'editorial',
    'editorial-related',
    'faceted',
    'featured',
    'grid',
    'grouped',
    'index',
    'list',
    'rows',
    'search-results',
    'tiles',
    'destinations',
  ]) {
    const html = render(variant, [primary, second]);
    if (variant === 'editorial-related') {
      assert.ok(!html.includes('Learn &amp; practice'), variant);
      assert.ok(html.includes('Example Person'), variant);
      assert.equal((html.match(/data-wt-entry/g) ?? []).length, 1, variant);
      continue;
    }
    assert.ok(html.includes('Learn &amp; practice'), variant);
    assert.ok(html.includes('A real description'), variant);
    assert.ok(html.includes('90 min'), variant);
    assert.ok(html.includes('href="lesson-detail.html"'), variant);
    assert.ok(!html.includes('<p></p>'), variant);
    assert.equal((html.match(/data-wt-entry/g) ?? []).length, 2, variant);
  }
});
test('featured and standard layouts disclose identical limits and retain live status', () => {
  const items = Array.from(
    { length: LIMITS.maxCollectionItems + 3 },
    (_, i) => ({ ...primary, id: 'item-' + i }),
  );
  for (const variant of ['grid', 'featured', 'search-results']) {
    const html = render(variant, items);
    assert.equal(
      (html.match(/data-wt-entry/g) ?? []).length,
      LIMITS.maxCollectionItems,
    );
    assert.ok(
      html.includes(
        'Showing the first ' +
          LIMITS.maxCollectionItems +
          ' of ' +
          items.length +
          ' items.',
      ),
    );
    assert.ok(
      html.includes(
        variant === 'search-results'
          ? 'data-wt-search-results'
          : 'data-wt-search-status',
      ),
    );
  }
});
test('empty, self-referential and editorial-related collections have appropriate markup', () => {
  assert.ok(render('grid', []).includes('No items listed'));
  assert.ok(!render('grid', []).includes('scheduled'));
  assert.ok(!render('compact', [primary], detail).includes('href='));
  assert.equal(render('editorial-related', [primary]), '');
  assert.ok(
    render('editorial-related', [primary, second]).includes(
      'wt-collection--editorial',
    ),
  );
});
test('related collections omit the current item and planned offerings stay unconfirmed', () => {
  const related = itemCollection(
    'compact',
    { bind: { scope: 'related' } },
    {
      website: {
        ...base,
        items: [primary, second],
        pages: [{ ...detail, items: ['lesson', 'person'] }],
      },
      page: { ...detail, items: ['lesson', 'person'] },
      pack,
      pageHref: createPageLinker({
        website: { ...base, items: [primary, second], pages: [detail] },
        mode: 'static',
      }),
    },
  );
  assert.ok(!related.includes('Learn &amp; practice'));
  assert.ok(related.includes('Example Person'));
  const planned = itemCollection(
    'grid',
    {},
    {
      website: base,
      page: {
        id: 'programs',
        title: 'Programs',
        items: [],
        offerings: 'open-registration',
      },
      pack,
      pageHref: () => null,
    },
  );
  assert.ok(planned.includes('Programs are being planned'));
  assert.ok(!planned.includes('No items listed'));
});

test('the spotlight links only to another authored detail page', () => {
  const page = { id: 'collection', title: 'Explore', items: ['lesson'] };
  const node = { component: 'item-spotlight', variant: 'default' };
  const website = { ...base, items: [primary], pages: [page, detail] };
  const ctx = {
    website,
    page,
    pack,
    pageHref: createPageLinker({ website, mode: 'static' }),
  };
  const html = renderComponent(node, ctx, { nodes: 1 });
  assert.match(
    html,
    /href="lesson-detail.html"[^>]*>Learn &amp; practice<\/a>/,
  );
  assert.doesNotMatch(
    renderComponent(node, { ...ctx, page: detail }, { nodes: 1 }),
    /href=/,
  );
  assert.doesNotMatch(
    renderComponent(
      node,
      { ...ctx, website: { ...website, pages: [page] } },
      { nodes: 1 },
    ),
    /href=/,
  );
});
