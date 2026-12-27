import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loadReferenceRegistry,
  renderPage,
} from '../bundle/reference/index.mjs';
import {
  HOME_COLLECTIONS,
  HOME_LINK_LAYOUTS,
  groupByKind,
  homeLayoutCss,
} from '../bundle/reference/home-layouts.mjs';
import { itemCollection } from '../bundle/reference/render-components.mjs';

const registry = loadReferenceRegistry();
const packs = registry.listPacks().filter((pack) => !pack.acceptanceOnly);
const region = (pack, id) =>
  registry
    .getComposition(pack.patterns.home)
    .regions.find((entry) => entry.id === id);

test('every product design arranges its home entries differently from data alone', () => {
  const chosen = packs.map(
    (pack) => region(pack, 'featured').components[0].variant,
  );
  assert.equal(new Set(chosen).size, packs.length);
  for (const variant of chosen)
    assert.ok(HOME_COLLECTIONS.includes(variant), variant);
  const css = homeLayoutCss();
  assert.doesNotMatch(css, /\.wt-pack-/);
  for (const variant of HOME_COLLECTIONS.filter((name) => name !== 'kinds'))
    assert.ok(css.includes('.wt-collection--' + variant), variant);
  for (const variant of HOME_LINK_LAYOUTS)
    assert.ok(css.includes('.wt-links--' + variant), variant);
});

test('home arrangements keep every entry, page link and heading order for all sites', () => {
  for (const pack of packs)
    for (const website of registry.listWebsites()) {
      const page = website.pages.find((entry) => entry.intent === 'home');
      const html = renderPage({
        pack,
        brand: registry.getBrand('community'),
        website,
        pageId: page.id,
        registry,
        linkMode: 'static',
      }).html;
      const featured = html
        .split('data-region="featured"')[1]
        .split('data-region="')[0];
      assert.equal(
        (featured.match(/data-wt-entry/g) ?? []).length,
        page.items.length,
        pack.id + ' ' + website.id,
      );
      assert.ok(html.indexOf('<h1') < html.indexOf('data-region="featured"'));
      for (const part of featured.split('<h3').slice(0, 1))
        assert.match(part, /<h2/);
    }
});

test('no opening section repeats the entries listed below it', () => {
  for (const pack of packs)
    for (const website of registry.listWebsites()) {
      const page = website.pages.find((entry) => entry.intent === 'home');
      const html = renderPage({
        pack,
        brand: registry.getBrand('community'),
        website,
        pageId: page.id,
        registry,
        linkMode: 'static',
      }).html;
      const opening = html
        .split('data-region="hero"')[1]
        .split('data-region="')[0];
      const pillars =
        html.match(
          /<ul class="wt-links wt-links--pillars">[\s\S]*?<\/ul>/,
        )?.[0] ?? '';
      for (const id of page.items) {
        const { title } = website.items.find((item) => item.id === id);
        const headings = [
          ...opening.matchAll(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/g),
        ].map(([, text]) => text.replace(/<[^>]+>/g, '').trim());
        assert.ok(
          !headings.includes(title),
          pack.id + ' ' + website.id + ' ' + title,
        );
        assert.ok(
          !pillars.includes('>' + title + '<'),
          pack.id + ' ' + website.id + ' ' + title,
        );
      }
    }
});

test('entries keep their offer in every arrangement', () => {
  const offer = {
    facts: [{ label: 'Price', value: '$25.00' }],
    action: { kind: 'register', href: 'https://checkout.example.invalid/x' },
  };
  const items = [
    { id: 'one', kind: 'class', title: 'One', offer },
    { id: 'two', kind: 'custom', title: 'Two' },
  ];
  const page = {
    id: 'home',
    intent: 'home',
    title: 'Home',
    items: ['one', 'two'],
  };
  for (const variant of HOME_COLLECTIONS) {
    const html = itemCollection(
      variant,
      {},
      { page, website: { pages: [page], items }, pack: packs[0] },
    );
    assert.equal(html.split('website.offer.register').length - 1, 1, variant);
    assert.match(html, /\$25\.00/);
  }
});

test('entries group by type in authored order with a neutral heading for unknown types', () => {
  const groups = groupByKind(
    [
      { kind: 'article' },
      { kind: 'class' },
      { kind: 'article' },
      { kind: 'constructor' },
    ],
    ['a', 'b', 'c', 'd'],
  );
  assert.deepEqual(groups, [
    { heading: 'Stories', entries: ['a', 'c'] },
    { heading: 'Classes', entries: ['b'] },
    { heading: 'More to explore', entries: ['d'] },
  ]);
});
