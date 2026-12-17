import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detailContent,
  detailInnerHtml,
} from '../bundle/reference/detail-layouts.mjs';

const variants = ['immersive', 'product', 'split', 'editorial', 'structured'];
const primary = {
  id: 'program',
  kind: 'program',
  title: 'Program',
  summary: 'Learn & practice',
  body: ['First lesson', 'Second lesson'],
  durationMinutes: 90,
  person: 'teacher',
};
const person = {
  id: 'teacher',
  kind: 'person',
  title: 'Example Educator',
  summary: 'Authored biography',
};
const secondary = { id: 'class', kind: 'class', title: 'Other class' };
const page = {
  id: 'program-detail',
  intent: 'detail',
  title: 'Program overview',
  items: ['program', 'class'],
};
const website = {
  items: [primary, person, secondary],
  pages: [
    page,
    { id: 'profile', intent: 'detail', items: ['teacher'] },
    { id: 'interest', intent: 'form' },
  ],
};
const media =
  '<img alt="Learning illustration" src="data:image/svg+xml;base64,AA==">';
const ctx = { website, page };
const blocks = {
  ...detailContent(page, website),
  media,
  pageHref: (id) => id + '.html',
};
const count = (html, part) => html.split(part).length - 1;

test('authored detail identity and explicit related person are stable', () => {
  assert.equal(blocks.primary, primary);
  assert.equal(blocks.person, person);
  assert.equal(detailContent(website.pages[1], website).person, undefined);
  assert.equal(
    detailContent({ ...page, items: ['teacher', 'class'] }, website).primary,
    person,
  );
  assert.equal(
    detailContent(
      { ...page, items: ['program'] },
      { ...website, items: [{ ...primary, person: 'missing' }, person] },
    ).person,
    undefined,
  );
});

test('all five variants preserve title, description, duration, media, person and safe destinations', () => {
  for (const variant of variants) {
    const html = detailInnerHtml(variant, ctx, blocks);
    for (const value of [
      '<h1 ',
      'Program overview',
      'Learn &amp; practice',
      'First lesson',
      'Second lesson',
      '90 min',
      media,
      'Example Educator',
      'Authored biography',
      'href="profile.html"',
      'href="interest.html"',
    ]) {
      assert.equal(count(html, value), 1, variant + ': ' + value);
    }
    assert.ok(!html.includes('<blockquote'));
    assert.ok(html.includes('wt-detail--' + variant));
  }
});

test('missing optional data and unavailable actions do not create empty cards or false links', () => {
  for (const variant of variants) {
    const html = detailInnerHtml(
      variant,
      { website: { pages: [page] }, page },
      { title: 'Standalone', pageHref: () => null },
    );
    for (const absent of [
      '<figure',
      'wt-detail__support',
      'wt-detail__person',
      '<dl',
      'href=',
      '<p></p>',
      'wt-detail__sku',
    ])
      assert.ok(!html.includes(absent), variant + ': ' + absent);
    assert.equal(count(html, '<h1 '), 1);
  }
});

test('description fallback, duplicate summary and escaping work across layouts', () => {
  for (const variant of variants) {
    const html = detailInnerHtml(
      variant,
      {
        ...ctx,
        page: { ...page, description: '<script>description</script>' },
      },
      {
        primary: { body: ['<script>description</script>'] },
        title: '<title>',
        pageHref: () => null,
      },
    );
    assert.equal(count(html, '&lt;script&gt;description&lt;/script&gt;'), 1);
    assert.ok(html.includes('&lt;title&gt;'));
    assert.ok(!html.includes('<script>'));
    assert.ok(!html.includes('href='));
  }
});
