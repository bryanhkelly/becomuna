import test from 'node:test';
import assert from 'node:assert/strict';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { renderPage } from '../bundle/reference/render.mjs';
import {
  staticPageFile,
  createPageLinker,
} from '../bundle/reference/links.mjs';

test('unsafe and colliding export filenames are rejected', () => {
  assert.equal(staticPageFile('home'), 'index.html');
  for (const id of ['../bad', 'a/b', 'index', 'A', 'a.html'])
    assert.throws(() => staticPageFile(id));
  assert.equal(
    createPageLinker({ website: { pages: [{ id: 'home' }] }, mode: 'static' })(
      'missing',
    ),
    null,
  );
});

test('each product pack exposes every fixture page and only valid static destinations', () => {
  const registry = loadReferenceRegistry();
  const brand = registry.listBrands()[0];
  for (const pack of registry.listPacks().filter((p) => !p.acceptanceOnly)) {
    for (const website of registry.listWebsites()) {
      const destinations = new Set(
        website.pages.map((p) => staticPageFile(p.id)),
      );
      for (const page of website.pages) {
        const html = renderPage({
          pack,
          brand,
          website,
          pageId: page.id,
          registry,
          linkMode: 'static',
        }).html;
        const label = pack.id + '/' + website.id + '/' + page.id;
        const hrefs = [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map(
          (m) => m[1],
        );
        for (const href of hrefs) {
          assert.ok(
            href === '#main' || destinations.has(href),
            label + ' invalid anchor: ' + href,
          );
        }
        assert.match(html, /aria-label="All website pages"/, label);
        for (const destination of destinations)
          assert.ok(
            hrefs.includes(destination),
            label + ' unreachable: ' + destination,
          );
      }
    }
  }
});

test('distributed directories list actual locations and instructor details expose contact', () => {
  const registry = loadReferenceRegistry();
  const brand = registry.listBrands()[0];
  const distributed = registry.getWebsite('distributed-institution');
  const instructor = registry.getWebsite('independent-instructor');
  for (const pack of registry.listPacks().filter((p) => !p.acceptanceOnly)) {
    const directory = renderPage({
      pack,
      brand,
      website: distributed,
      pageId: 'locations',
      registry,
      linkMode: 'static',
    }).html;
    for (const item of distributed.items)
      assert.ok(
        directory.includes(item.title),
        pack.id + ' missing ' + item.id,
      );
    assert.doesNotMatch(directory, /Biography placeholder/);
    const detail = renderPage({
      pack,
      brand,
      website: instructor,
      pageId: 'class-detail',
      registry,
      linkMode: 'static',
    }).html;
    assert.match(
      detail,
      /href="contact.html" data-activity-action="website.detail.inquire" data-activity-target="contact">Contact us<\/a>/,
    );
  }
});
