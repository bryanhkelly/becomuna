import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleInnerHtml } from '../bundle/reference/editorial-layouts.mjs';

const variants = ['magazine', 'multimedia', 'feature', 'longform'];
const art = { summary: 'Authored introduction' };
const page = { title: 'Learning & community' };
const paras = ['First paragraph', 'Second paragraph'];
const media = '<img alt="Learners" src="data:image/svg+xml;base64,AA==">';
const render = (variant, options = {}) =>
  articleInnerHtml(
    variant,
    { blocks: { media } },
    { art, page, paras, ...options },
  );

test('all editorial layouts preserve authored text, media and a single primary heading', () => {
  for (const variant of variants) {
    const html = render(variant);
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
    for (const value of [
      'Learning &amp; community',
      art.summary,
      ...paras,
      media,
    ]) {
      assert.equal(html.split(value).length, 2, `${variant}: ${value}`);
    }
    assert.match(html, /<figure class="wt-article__figure">/);
    assert.doesNotMatch(html, /<aside|<blockquote|<figcaption/);
  }
});

test('feature prose is a lead paragraph and magazine keeps its editorial columns', () => {
  assert.match(
    render('feature'),
    /<p class="wt-article__lead">First paragraph<\/p>/,
  );
  assert.match(render('magazine'), /wt-article__mag-columns/);
  assert.match(render('magazine'), /wt-dropcap/);
  assert.equal(
    new Set(variants.map((variant) => render(variant))).size,
    variants.length,
  );
});

test('summary fallback is not duplicated and missing media leaves no empty figure', () => {
  for (const variant of variants) {
    const html = articleInnerHtml(
      variant,
      {},
      { art, page, paras: [' ', art.summary] },
    );
    assert.equal(html.split(art.summary).length, 2);
    assert.doesNotMatch(html, /<figure|<p> <\/p>/);
  }
});

test('empty body retains authored summary and untrusted content is escaped', () => {
  for (const variant of variants) {
    const html = render(variant, {
      art: { summary: '<script>summary</script>' },
      page: { title: '<title>' },
      paras: [],
    });
    assert.match(html, /&lt;script&gt;summary&lt;\/script&gt;/);
    assert.match(html, /&lt;title&gt;/);
    assert.doesNotMatch(html, /<script>/);
  }
});
