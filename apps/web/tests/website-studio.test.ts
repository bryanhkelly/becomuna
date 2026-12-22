import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WebsiteBrandDraft } from '@becomuna/brentwood';
import { renderWebsiteSnapshot } from '../../../packages/website-renderer/delivery.mjs';
import { siteReleaseInstallPayload } from '../../../packages/website-renderer/site-release.mjs';
import {
  compileStudioWebsite,
  designChoice,
  initialStudioDraft,
  isDesignPack,
  restoreStudioDraft,
  studioBrandTokens,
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

void test('a saved revision restores the draft it was made from', () => {
  for (const draft of [full, minimal]) {
    const restored = restoreStudioDraft(
      compileStudioWebsite(draft, websiteId),
      studioBrandTokens(draft, websiteId),
      draft.designId,
    );
    assert.deepEqual(restored, draft);
  }
  assert.equal(restoreStudioDraft({ identity: 'legacy' }, {}, 'x'), null);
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
