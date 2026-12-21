import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matchesEntry,
  interactionScript,
} from '../bundle/reference/interactions.mjs';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { renderPage } from '../bundle/reference/render.mjs';

test('search matches all case-insensitive words and combines kind and section scope', () => {
  const entry = {
    text: 'Digital Skills Workshop',
    kind: 'class',
    inScope: 'true',
  };
  assert.ok(matchesEntry(entry, { query: ' SKILLS digital ' }));
  assert.ok(
    matchesEntry(entry, { query: 'workshop', kind: 'class', scoped: true }),
  );
  assert.ok(!matchesEntry(entry, { query: 'workshop unknown' }));
  assert.ok(!matchesEntry(entry, { kind: 'person' }));
  assert.ok(!matchesEntry({ ...entry, inScope: 'false' }, { scoped: true }));
});
test('browser payload is self-contained and does not submit remotely', () => {
  assert.doesNotThrow(() => new Function(interactionScript()));
  assert.doesNotMatch(
    interactionScript(),
    /fetch\(|localStorage|sessionStorage/,
  );
});
test('all discovered packs render live search markup and bounded results', () => {
  const registry = loadReferenceRegistry();
  const website = registry.getWebsite('shcu-demo');
  for (const pack of registry.listPacks()) {
    const html = renderPage({
      pack,
      website,
      brand: registry.getBrand('community'),
      pageId: 'search-mixed',
      registry,
    }).html;
    assert.match(html, /data-wt-search /);
    assert.match(html, /data-wt-search-results/);
    assert.match(html, /data-wt-entry/);
    assert.doesNotMatch(html, /readonly/);
  }
});

test('shared public search exposes change semantics and classified filters across discovered packs', () => {
  const registry = loadReferenceRegistry();
  const website = registry.getWebsite('shcu-demo');
  const observed = new Set();
  for (const pack of registry.listPacks().filter((p) => !p.acceptanceOnly)) {
    const html = renderPage({
      pack,
      website,
      brand: registry.getBrand('community'),
      pageId: 'search-mixed',
      registry,
    }).html;
    assert.match(
      html,
      /data-wt-search data-activity-action="website.search.use" data-activity-trigger="change"/,
    );
    // Compositions may expose kind filters, scope filters, or neither.
    // Classify every rendered control rather than requiring all packs to use
    // the same filter design.
    for (const match of html.matchAll(
      /<button\b[^>]*data-wt-(kind|scope)="[^"]*"[^>]*>/g,
    )) {
      assert.match(
        match[0],
        new RegExp('data-activity-action="website.filter.' + match[1] + '"'),
        pack.id,
      );
      observed.add(match[1]);
    }
  }
  assert.ok(
    observed.has('kind'),
    'kind filters are exercised by the portfolio',
  );
});
