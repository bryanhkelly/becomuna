import test from 'node:test';
import assert from 'node:assert/strict';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { renderPage } from '../bundle/reference/render.mjs';
import { createHostPageCache } from '../bundle/reference/host-page-cache.mjs';
import { validateActivityMarkup } from '../bundle/reference/validate-activity-markup.mjs';

const registry = loadReferenceRegistry();
const website = registry.getWebsite('shcu-demo');
const pack = registry.getPack('heritage');
const brand = registry.getBrand('collegiate');
const base = {
  registry,
  website,
  pack,
  brand,
  linkMode: 'host',
  pageBase: '/sites/shcu/pages',
};
const media = {
  page: 'home',
  role: 'hero',
  src: '/sites/shcu/media/asset-v5',
  width: 800,
  height: 400,
  alt: 'Tenant "class"',
};
const inquiry = {
  pageId: 'interest',
  action: '/sites/shcu/inquiries',
  submissionToken: 'x'.repeat(40),
  consentText: 'School follow-up only.',
};
const sessions = [
  {
    id: 'live-1',
    item: 'c1',
    start: '2031-04-07T17:00:00Z',
    end: '2031-04-07T18:00:00Z',
    timezone: 'America/Los_Angeles',
    modality: 'local',
  },
];

test('host media is explicit and restricted to a same-origin route and known target', () => {
  const render = (hostBindings) =>
    renderPage({ ...base, pageId: 'home', hostBindings }).html;
  const html = render({ media: [media] });
  assert.match(html, /src="\/sites\/shcu\/media\/asset-v5"/);
  assert.match(html, /alt="Tenant &quot;class&quot;"/);
  assert.doesNotMatch(html, /data:image/);
  for (const src of [
    '//evil.example/a',
    '/a/../b',
    '/a?secret=x',
    'https://evil.example/a',
    '/a%2fb',
  ])
    assert.throws(
      () => render({ media: [{ ...media, src }] }),
      /Invalid host binding/,
    );
  assert.throws(
    () => render({ media: [{ ...media, page: 'missing' }] }),
    /Invalid host binding/,
  );
  assert.throws(
    () =>
      renderPage({
        ...base,
        linkMode: 'static',
        pageId: 'home',
        hostBindings: { media: [media] },
      }),
    /require host delivery/,
  );
});

test('host inquiry uses a real host POST contract only when explicitly bound', () => {
  const render = (hostBindings) =>
    renderPage({ ...base, pageId: 'interest', hostBindings }).html;
  const empty = render(undefined);
  assert.doesNotMatch(empty, /<form|Practice inquiry form/);
  const html = render({ inquiries: [inquiry] });
  assert.match(html, /method="post" action="\/sites\/shcu\/inquiries"/);
  assert.match(html, /name="submissionToken"/);
  assert.match(html, /name="message"/);
  assert.doesNotMatch(html, /data-wt-demo-form|<script/);
  const result = validateActivityMarkup(html, {
    pageId: 'interest',
    pageIds: website.pages.map((p) => p.id),
  });
  assert.deepEqual(result.errors, []);
  assert.throws(
    () => render({ inquiries: [{ ...inquiry, action: '//evil.example' }] }),
    /Invalid host binding/,
  );
});

test('an explicit inquiry form identity is valid only on a form page and never creates a POST binding', () => {
  const formId = '00000000-0000-4000-8000-000000000002';
  const bind = (pageId, inquiryFormId) => ({
    ...website,
    pages: website.pages.map((p) =>
      p.id === pageId ? { ...p, inquiryFormId } : p,
    ),
  });
  const html = renderPage({
    ...base,
    website: bind('interest', formId),
    pageId: 'interest',
  }).html;
  assert.doesNotMatch(html, /<form|name="submissionToken"/);
  for (const invalid of ['', null, 'not-a-form'])
    assert.throws(
      () =>
        renderPage({
          ...base,
          website: bind('interest', invalid),
          pageId: 'interest',
        }),
      /Invalid inquiry form binding/,
    );
  assert.throws(
    () =>
      renderPage({ ...base, website: bind('home', formId), pageId: 'home' }),
    /Invalid inquiry form binding/,
  );
});

test('host schedule never presents sample sessions and validates live instants', () => {
  const render = (hostBindings) =>
    renderPage({ ...base, pageId: 'schedule-mixed', hostBindings }).html;
  assert.match(render(undefined), /No dated sessions listed/);
  const html = render({ schedules: [{ pageId: 'schedule-mixed', sessions }] });
  assert.match(html, /2031-04-07/);
  assert.match(html, /10:00 AM – 11:00 AM/);
  assert.doesNotMatch(
    html,
    /Sample schedule only|data-wt-schedule-controls|<script/,
  );
  assert.throws(
    () =>
      render({
        schedules: [
          {
            pageId: 'schedule-mixed',
            sessions: [{ ...sessions[0], start: '2031-04-07T10:00:00' }],
          },
        ],
      }),
    /Invalid host binding/,
  );
});

test('public page cache isolates content and publication and bypasses request-bound pages', () => {
  const cache = createHostPageCache({ registry, maxEntries: 2 });
  const options = {
    ...base,
    visibility: 'published',
    publicationId: 'release-a',
    pageId: 'home',
  };
  assert.equal(cache.render(options).cacheStatus, 'miss');
  assert.equal(cache.render(options).cacheStatus, 'hit');
  assert.equal(
    cache.render({ ...options, publicationId: 'release-b' }).cacheStatus,
    'miss',
  );
  assert.equal(
    cache.render({ ...options, website: { ...website, name: 'Changed site' } })
      .cacheStatus,
    'miss',
  );
  assert.equal(cache.size, 2);
  assert.equal(
    cache.render({ ...options, visibility: 'preview' }).cacheStatus,
    'bypass',
  );
  assert.equal(
    cache.render({
      ...options,
      pageId: 'interest',
      hostBindings: { inquiries: [inquiry] },
    }).cacheStatus,
    'bypass',
  );
  assert.equal(
    cache.render({ ...options, pageId: 'schedule-mixed' }).cacheStatus,
    'bypass',
  );
  assert.equal(
    cache.render({ ...options, pageId: 'search-mixed', searchQuery: 'class' })
      .cacheStatus,
    'bypass',
  );
  cache.clear();
  assert.equal(cache.size, 0);
});

test('hosted footer omits demo fallback and excludes context-only pages', () => {
  const noNotice = { ...website };
  delete noNotice.notice;
  const detail = noNotice.pages.find((p) => p.intent === 'detail');
  assert.ok(detail);
  const authored = {
    ...noNotice,
    pages: noNotice.pages.map((p) =>
      p.id === detail.id ? { ...p, footerNavigation: false } : p,
    ),
  };
  for (const design of registry.listPacks().filter((p) => !p.acceptanceOnly)) {
    for (const page of authored.pages) {
      const html = renderPage({
        ...base,
        pack: design,
        website: authored,
        pageId: page.id,
      }).html;
      assert.doesNotMatch(
        html,
        /Synthetic demonstration content\./,
        design.id + ' ' + page.id,
      );
      const footer = html.match(/<div class="wt-footer">[\s\S]*?<\/nav>/)?.[0];
      if (footer)
        assert.ok(
          !footer.includes('data-activity-target="' + detail.id + '"'),
          design.id + ' ' + page.id,
        );
    }
  }
  const exact = renderPage({
    ...base,
    website: { ...authored, notice: 'Institution notice' },
    pageId: 'home',
  }).html;
  assert.match(exact, /Institution notice/);
  assert.throws(
    () =>
      renderPage({
        ...base,
        website: {
          ...authored,
          pages: authored.pages.map((p, i) =>
            i === 0 ? { ...p, footerNavigation: 'false' } : p,
          ),
        },
        pageId: 'home',
      }),
    /Invalid footer navigation/,
  );
});
