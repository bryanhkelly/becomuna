import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WebsiteBrandDraft } from '@becomuna/brentwood/pages';
import { renderWebsiteSnapshot } from '../../../packages/website-renderer/delivery.mjs';
import { siteReleaseInstallPayload } from '../../../packages/website-renderer/site-release.mjs';
import {
  compileStudioWebsite,
  designChoice,
  initialStudioDraft,
  isDesignPack,
  restoreStudioDraft,
  siteStorySuggestion,
  studioBrandTokens,
  studioDraftPreview,
  studioPages,
  studioWireframe,
  studioPalettes,
  studioTypography,
  validStudioDraft,
} from '../src/lib/website-studio.js';

const websiteId = '6F1C0A52-3B7D-4E8F-9A10-2B3C4D5E6F70';
const packs = siteReleaseInstallPayload().packs as {
  code: string;
  displayName: string;
  contract: Record<string, unknown>;
}[];

const full: WebsiteBrandDraft = {
  ...initialStudioDraft('Harbor Learning Collective', 'version-atlas'),
  heroHeadline: 'Learning by the water',
  welcomeMessage: 'Free classes for working adults.',
  about: 'Community-rooted learning for adults and families.',
  vision: 'Every neighbor a lifelong learner.',
  communityStory: 'Started in a boathouse in 1998.',
  leadershipWelcome: 'We are glad you are here.',
  faculty: 'Kai Moreno',
  contact: 'learning@example.org',
  palette: 'harbor',
  typography: 'Humanist sans',
};

const minimal: WebsiteBrandDraft = {
  ...initialStudioDraft('Harbor Learning Collective', 'version-atlas'),
  about: 'Community-rooted learning.',
  contact: 'learning@example.org',
  pageOrder: ['home', 'contact', 'about'],
};

void test('a draft needs identity, about, contact, a design and a home-first order with contact', () => {
  assert.equal(validStudioDraft(full), true);
  assert.equal(validStudioDraft(minimal), true);
  assert.equal(validStudioDraft({ ...full, about: ' ' }), false);
  assert.equal(validStudioDraft({ ...full, designId: '' }), false);
  assert.equal(
    validStudioDraft({ ...full, pageOrder: ['about', 'home', 'contact'] }),
    false,
  );
  assert.equal(validStudioDraft({ ...full, pageOrder: ['home'] }), false);
  assert.equal(validStudioDraft({ ...full, palette: 'neon' }), false);
  assert.equal(validStudioDraft({ ...full, typography: 'Comic' }), false);
});

void test('every pinned design renders every compiled draft, palette and typography', () => {
  assert.equal(packs.length, 11);
  for (const pack of packs) {
    assert.equal(isDesignPack(pack.contract), true, pack.code);
    for (const [index, draft] of [full, minimal].entries()) {
      const palette = studioPalettes[index % studioPalettes.length]!.id;
      for (const role of studioTypography) {
        const shaped = { ...draft, palette, typography: role };
        const rendered = renderWebsiteSnapshot({
          templateContract: pack.contract,
          brandTokens: studioBrandTokens(shaped, websiteId),
          content: compileStudioWebsite(shaped, websiteId),
        }) as { html: string; title: string } | null;
        assert.ok(rendered, pack.code);
        assert.equal(rendered.title, 'Harbor Learning Collective');
        assert.match(rendered.html, /learning@example\.org/, pack.code);
      }
    }
  }
  for (const palette of studioPalettes) {
    const rendered = renderWebsiteSnapshot({
      templateContract: packs[0]!.contract,
      brandTokens: studioBrandTokens(
        { ...full, palette: palette.id },
        websiteId,
      ),
      content: compileStudioWebsite(full, websiteId),
    });
    assert.ok(rendered, palette.id);
  }
});

void test('compiled pages use the matching intents without new studio fields', () => {
  const compiled = compileStudioWebsite(full, websiteId).website;
  assert.deepEqual(
    compiled.pages.map((page) => [page.id, page.intent]),
    [
      ['home', 'home'],
      ['about', 'editorial'],
      ['leadership', 'directory'],
      ['programs', 'collection'],
      ['contact', 'contact'],
    ],
  );
  assert.equal(
    compiled.pages.find((page) => page.id === 'contact')?.description,
    'learning@example.org',
  );
  assert.equal(
    compiled.pages.find((page) => page.id === 'programs')?.offerings,
    'open-registration',
  );
  assert.equal(
    compiled.pages.find((page) => page.id === 'programs')?.items.length,
    0,
  );
  assert.deepEqual(compiled.items.find((item) => item.id === 'about')?.body, [
    'Community-rooted learning for adults and families.',
  ]);
  assert.equal(
    compiled.pages.find((page) => page.id === 'about')?.description,
    undefined,
  );
});

void test('required copy alone publishes no placeholder, blank page or repeated name', () => {
  const draft: WebsiteBrandDraft = {
    ...initialStudioDraft('Harbor Learning Collective', 'version-atlas'),
    about: 'Community-rooted learning.',
    contact: 'learning@example.org',
  };
  const content = compileStudioWebsite(draft, websiteId);
  assert.deepEqual(
    content.website.pages.map((page) => page.id),
    ['home', 'about', 'programs', 'contact'],
  );
  assert.deepEqual(content.website.pages[0]?.items, []);
  assert.doesNotMatch(JSON.stringify(content), /must be confirmed/);
  for (const pack of packs) {
    const rendered = renderWebsiteSnapshot({
      templateContract: pack.contract,
      brandTokens: studioBrandTokens(draft, websiteId),
      content,
    });
    assert.ok(rendered, pack.code);
    assert.doesNotMatch(
      rendered.html,
      /must be confirmed|No items listed|No directory entries|Synthetic|class="wt-item__meta"/,
      pack.code,
    );
    assert.match(rendered.html, /data-activity-target="home"[^>]*>Home</);
    assert.match(rendered.html, /<title>Harbor Learning Collective<\/title>/);
  }
  // The studio still offers the blank page, in its usual place.
  assert.deepEqual(
    restoreStudioDraft(
      content,
      studioBrandTokens(draft, websiteId),
      draft.designId,
    ),
    draft,
  );
  // One line of leadership text is enough to publish the page.
  assert.ok(
    compileStudioWebsite(
      { ...draft, leadershipWelcome: 'Welcome.' },
      websiteId,
    ).website.pages.some((page) => page.id === 'leadership'),
  );
});

void test('a saved revision restores the draft it was made from', () => {
  for (const draft of [full, minimal]) {
    const restored = restoreStudioDraft(
      compileStudioWebsite(draft, websiteId),
      studioBrandTokens(draft, websiteId),
      draft.designId,
    );
    // Leadership comes back to its place, unpublished while it is blank.
    assert.deepEqual(restored, {
      ...draft,
      pageOrder:
        draft === minimal
          ? ['home', 'leadership', 'contact', 'about']
          : draft.pageOrder,
    });
  }
  assert.equal(restoreStudioDraft({ identity: 'legacy' }, {}, 'x'), null);
  const legacy = compileStudioWebsite(full, websiteId);
  legacy.website.items.push(
    {
      id: 'leadership',
      kind: 'article',
      title: 'Leadership',
      summary: 'We are glad you are here.',
    },
    {
      id: 'contact',
      kind: 'article',
      title: 'Contact',
      summary: 'learning@example.org',
    },
  );
  for (const page of legacy.website.pages) {
    if (page.id === 'leadership') {
      page.intent = 'editorial';
      page.items = ['leadership', 'faculty'];
      delete page.description;
    }
    if (page.id === 'contact') {
      page.intent = 'editorial';
      page.items = ['contact'];
      delete page.description;
    }
  }
  assert.deepEqual(
    restoreStudioDraft(
      legacy,
      studioBrandTokens(full, websiteId),
      full.designId,
    ),
    full,
  );
});

void test('a design card shows the pack name and its principle', () => {
  const atlas = packs.find((pack) => pack.code === 'atlas')!;
  assert.deepEqual(
    designChoice({
      versionId: 'version-atlas',
      name: atlas.displayName,
      contract: atlas.contract,
    }),
    {
      id: 'version-atlas',
      name: 'Atlas',
      description: 'Discovery and retrieval',
    },
  );
});

void test('every design draws a grayscale wireframe of every page, empty or written', () => {
  const empty = initialStudioDraft('', 'version-atlas');
  for (const pack of packs) {
    for (const draft of [empty, full, minimal]) {
      for (const page of studioPages) {
        const { brandTokens, content } = studioWireframe(draft, page.id);
        const rendered = renderWebsiteSnapshot({
          templateContract: pack.contract,
          brandTokens,
          content,
        });
        assert.ok(rendered?.html, `${pack.code} ${page.id}`);
        assert.doesNotMatch(
          rendered.html,
          /#0b6e4f|#1d4ed8/i,
          'no brand color',
        );
        // The chosen page, when the draft has it, is the one the document opens on.
        const included = (draft.pageOrder ?? []).includes(page.id);
        const intent = compileStudioWebsite(full, 'w').website.pages.find(
          (item) => item.id === (included ? page.id : 'home'),
        )?.intent;
        assert.match(
          rendered.html,
          new RegExp(
            `id="site-page-home" data-home data-wt-intent="${intent}"`,
          ),
          `${pack.code} ${page.id}`,
        );
      }
    }
  }
});

void test('the draft preview is the content the draft saves', () => {
  const preview = studioDraftPreview(full, websiteId);
  assert.deepEqual(preview.content, compileStudioWebsite(full, websiteId));
  assert.deepEqual(preview.brandTokens, studioBrandTokens(full, websiteId));
  assert.equal(studioDraftPreview(full, '').content.website.id, 'site-draft');
});

void test('the site story, else the brief story, is suggested only while reuse is granted', () => {
  const brief = {
    fields: {
      'community.story': { state: 'known', value: ' From the brief. ' },
    },
  };
  assert.equal(
    siteStorySuggestion(' Started in a boathouse. ', brief, true),
    'Started in a boathouse.',
  );
  assert.equal(siteStorySuggestion('', brief, true), 'From the brief.');
  assert.equal(siteStorySuggestion('Started here.', brief, false), '');
  assert.equal(siteStorySuggestion('', null, true), '');
  assert.equal(
    siteStorySuggestion(
      '',
      { fields: { 'community.story': { state: 'unknown' } } },
      true,
    ),
    '',
  );
  assert.equal(siteStorySuggestion('x'.repeat(2500), null, true).length, 2000);
});
