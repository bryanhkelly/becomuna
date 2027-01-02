import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { URL, fileURLToPath } from 'node:url';
import { canonicalJson, sha256 } from './identity.mjs';
import { rehearseReferenceBundle } from './rehearse-reference-bundle.mjs';
import { verifyReferenceBundle } from './verify-reference-bundle.mjs';
import {
  bundleManifestPath,
  bundleManifestSha256,
  bundleRoot,
  bindHostSnapshot,
  buildInstalledSiteContract,
  installedSiteKind,
  listReleasePacks,
  renderHostPage,
  renderSiteSnapshot,
  siteRendererIdentity,
  validateInstalledSiteContract,
} from './site-renderer.mjs';
import {
  isInstalledRendererContract,
  renderWebsiteSnapshot,
} from './delivery.mjs';

const clone = (value) => globalThis.structuredClone(value);
const evidence = JSON.parse(
  readFileSync(
    new URL(
      './evidence/reference-1.26.0-consumer-evidence.json',
      import.meta.url,
    ),
    'utf8',
  ),
);

// Two contrasting synthetic institutions with different hierarchy, names and
// page purposes. No registry fixture identity or real tenant content.
const harbor = {
  format: 'website-templates-website/v1',
  id: 'harbor-learning',
  version: '1.0.0',
  name: 'Harbor Learning Collective',
  notice: 'Offerings and schedules are confirmed each term.',
  tagline: 'Learning by the water',
  items: [
    {
      id: 'welcome',
      kind: 'article',
      title: 'Welcome aboard',
      summary: 'Free classes for working adults.',
    },
    {
      id: 'boat-repair',
      kind: 'program',
      title: 'Boat repair basics',
      summary: 'Hands-on repair skills.',
      body: ['Eight evenings in the community workshop.'],
      person: 'kai',
    },
    {
      id: 'navigation',
      kind: 'program',
      title: 'Coastal navigation',
      summary: 'Charts, tides and safety.',
    },
    {
      id: 'kai',
      kind: 'person',
      title: 'Kai Moreno',
      summary: 'Workshop lead.',
    },
    {
      id: 'story',
      kind: 'article',
      title: 'A season on the docks',
      summary: 'Learners reflect on the term.',
      body: ['Participants rebuilt a dinghy together.'],
    },
  ],
  pages: [
    {
      id: 'home',
      intent: 'home',
      title: 'Welcome aboard',
      items: ['welcome', 'boat-repair'],
    },
    {
      id: 'programs',
      intent: 'collection',
      title: 'Programs',
      items: ['boat-repair', 'navigation'],
    },
    {
      id: 'boat-repair',
      intent: 'detail',
      title: 'Boat repair basics',
      items: ['boat-repair'],
    },
    { id: 'people', intent: 'directory', title: 'Instructors', items: ['kai'] },
    { id: 'stories', intent: 'editorial', title: 'Stories', items: ['story'] },
    {
      id: 'contact',
      intent: 'contact',
      title: 'Visit the workshop',
      description: 'Pier 4, open weekday evenings.',
    },
  ],
  nav: [
    { id: 'home' },
    { id: 'programs', children: [{ id: 'boat-repair' }] },
    { id: 'people' },
    { id: 'stories' },
    { id: 'contact' },
  ],
};
const ridge = {
  format: 'website-templates-website/v1',
  id: 'ridge-adult-school',
  version: '2.1.0',
  name: 'Ridge Adult School',
  notice: 'Ridge Adult School is a public adult education program.',
  items: [
    {
      id: 'intro',
      kind: 'article',
      title: 'Finish your diploma',
      summary: 'Evening and weekend study.',
    },
    {
      id: 'diploma',
      kind: 'program',
      title: 'High school diploma',
      summary: 'Self-paced credit recovery.',
    },
    {
      id: 'faq-guide',
      kind: 'resource',
      title: 'Enrollment guide',
      summary: 'What to bring on your first day.',
    },
  ],
  pages: [
    {
      id: 'home',
      intent: 'home',
      title: 'Finish your diploma',
      items: ['intro', 'diploma'],
    },
    {
      id: 'diploma',
      intent: 'detail',
      title: 'Diploma pathway',
      items: ['diploma'],
    },
    {
      id: 'help',
      intent: 'information',
      compositionId: 'editorial-feature',
      title: 'Getting help',
      items: ['faq-guide'],
    },
  ],
  nav: [{ id: 'home' }, { id: 'diploma' }, { id: 'help' }],
};
const brand = {
  format: 'website-templates-brand/v1',
  id: 'harbor-brand',
  version: '1.0.0',
  typography: 'humanist-sans',
  colors: { ink: '#1f2933', canvas: '#ffffff', accent: '#0b6e4f' },
};
const snapshot = (packId, website = harbor, brandTokens = brand) => ({
  templateContract: buildInstalledSiteContract(packId),
  brandTokens,
  content: { website },
});

test('vendored bundle is byte-identical to the pinned release manifest', () => {
  const result = verifyReferenceBundle(
    bundleRoot,
    bundleManifestPath,
    bundleManifestSha256,
  );
  assert.equal(result.manifest.version, 'reference-1.26.0');
  assert.equal(result.manifest.inventoryDigest, evidence.inventoryDigest);
  assert.equal(result.manifest.rendererDigest, evidence.rendererDigest);
});

test('vendored bundle reproduces upstream consumer evidence exactly', async () => {
  const report = await rehearseReferenceBundle({
    root: bundleRoot,
    manifestPath: bundleManifestPath,
    manifestSha256: bundleManifestSha256,
    upstreamEvidence: evidence,
  });
  assert.equal(report.cases.length, 418);
});

test('a modified bundle byte fails verification before execution', () => {
  const root = mkdtempSync(join(tmpdir(), 'becomuna-site-bundle-'));
  try {
    cpSync(bundleRoot, root, { recursive: true });
    const target = join(root, 'reference/util.mjs');
    writeFileSync(target, readFileSync(target, 'utf8') + '\n// changed\n');
    assert.throws(
      () =>
        verifyReferenceBundle(root, bundleManifestPath, bundleManifestSha256),
      /digest mismatch/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('every product pack builds an exact installable contract', () => {
  const packs = listReleasePacks();
  assert.equal(packs.length, evidence.productPackCount);
  assert.ok(!packs.includes('acceptance-lab'));
  for (const id of packs) {
    const contract = buildInstalledSiteContract(id);
    assert.equal(contract.kind, installedSiteKind);
    assert.equal(contract.pack.id, id);
    assert.deepEqual(contract.renderer, siteRendererIdentity());
    assert.equal(contract.packSha256, sha256(canonicalJson(contract.pack)));
    assert.ok(isInstalledRendererContract(contract));
  }
  assert.throws(() => buildInstalledSiteContract('acceptance-lab'));
  assert.throws(() => buildInstalledSiteContract('missing'));
});

test('tampered or downgraded installed contracts fail closed', () => {
  const base = buildInstalledSiteContract('classic');
  for (const mutate of [
    (c) => (c.renderer.adapterSha256 = 'a'.repeat(64)),
    (c) => (c.renderer.version = '1.14.0'),
    (c) => (c.release.manifestSha256 = 'b'.repeat(64)),
    (c) => (c.release.sourceRevision = 'c'.repeat(40)),
    (c) => (c.pack.presentation.radius = '99px'),
    (c) => {
      c.pack.presentation.radius = '2px';
      c.packSha256 = sha256(canonicalJson(c.pack));
      c.pack.patterns.home = 'unknown-composition';
      c.packSha256 = sha256(canonicalJson(c.pack));
    },
    (c) => {
      c.pack.css = 'body{}';
      c.packSha256 = sha256(canonicalJson(c.pack));
    },
    (c) => (c.extra = true),
  ]) {
    const contract = clone(base);
    mutate(contract);
    assert.throws(() => validateInstalledSiteContract(contract));
  }
});

test('distinct packs render the same content; one pack renders distinct sites', () => {
  const outputs = new Map();
  for (const id of listReleasePacks()) {
    const first = renderSiteSnapshot(snapshot(id));
    assert.deepEqual(renderSiteSnapshot(snapshot(id)), first);
    assert.equal(first.title, harbor.name);
    assert.match(first.definitionDigest, /^[a-f0-9]{64}$/);
    assert.ok(first.html.includes('Harbor Learning Collective'));
    assert.ok(first.html.includes('Eight evenings in the community workshop.'));
    assert.ok(first.html.includes('href="about:srcdoc#site-page-boat-repair"'));
    assert.equal(
      first.html.match(/<article class="wt-shell site-page"/g).length,
      6,
    );
    outputs.set(first.html, id);
  }
  assert.equal(outputs.size, listReleasePacks().length);
  const ridgeHtml = renderSiteSnapshot(snapshot('classic', ridge)).html;
  assert.ok(ridgeHtml.includes('Diploma pathway'));
  assert.ok(!ridgeHtml.includes('Harbor'));
  assert.notEqual(ridgeHtml, renderSiteSnapshot(snapshot('classic')).html);
});

test('composition changes alter output; recommendation metadata does not', () => {
  const plain = renderSiteSnapshot(snapshot('classic', ridge)).html;
  const moved = clone(ridge);
  moved.pages[2].compositionId = 'editorial-longform';
  assert.notEqual(renderSiteSnapshot(snapshot('classic', moved)).html, plain);
  const contract = buildInstalledSiteContract('classic');
  contract.pack.recommendationMetadata = { purpose: 'recommendation-only' };
  contract.packSha256 = sha256(canonicalJson(contract.pack));
  const relabelled = renderSiteSnapshot({
    templateContract: contract,
    brandTokens: brand,
    content: { website: ridge },
  });
  assert.equal(relabelled.html, plain);
});

test('delivered document is script-free, offline and internally consistent', () => {
  for (const id of listReleasePacks()) {
    const { html } = renderSiteSnapshot(snapshot(id));
    assert.ok(html.startsWith('<!DOCTYPE html>'));
    assert.match(html, /Content-Security-Policy/);
    assert.doesNotMatch(html, /<script|<link|<img|<form|https?:\/\//i);
    assert.doesNotMatch(html, /href="#|href="\?/);
    const ids = [...html.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(html.match(/<main /g).length, harbor.pages.length);
    assert.equal(html.match(/ data-home /g).length, 1);
  }
});

test('delivery carries the pinned home arrangements and opens menus without scripts', () => {
  for (const id of listReleasePacks()) {
    const { html } = renderSiteSnapshot(snapshot(id));
    const style = html.slice(0, html.indexOf('</style>'));
    const variant = pageHtml(html, 'home').match(
      /class="wt-collection wt-collection--home wt-collection--([a-z-]+)/,
    )?.[1];
    assert.ok(variant, id);
    assert.ok(style.includes('.wt-collection--' + variant), id);
    assert.match(
      style,
      /\(hover:hover\)\{.*:is\(:hover,:focus-within\)>\.wt-subnav\{display:block\}/s,
    );
    // The scripted control stays hidden: nothing here could operate it.
    for (const [button] of html.matchAll(/<button class="wt-subnav[^>]*>/g))
      assert.match(button, / hidden>$/);
  }
});

test('a detail page presents its person once', () => {
  for (const id of listReleasePacks()) {
    const site = clone(harbor);
    site.pages
      .find((page) => page.id === 'boat-repair')
      .items.push('kai', 'story');
    const { html } = renderSiteSnapshot(snapshot(id, site));
    const main = pageHtml(html, 'boat-repair').match(
      /<main [\s\S]*?<\/main>/,
    )[0];
    assert.equal(main.split('Workshop lead.').length - 1, 1, id);
    assert.ok(main.includes('A season on the docks'), id);
  }
});

test('tenant text is escaped everywhere', () => {
  const payload = '<script>alert(1)</script>"\'&<img src=x onerror=y>';
  const hostile = clone(harbor);
  hostile.name += payload;
  hostile.notice += payload;
  hostile.tagline += payload;
  for (const item of hostile.items) {
    item.title += payload;
    item.summary += payload;
    if (item.body) item.body = item.body.map((line) => line + payload);
  }
  for (const page of hostile.pages) {
    page.title += payload;
    page.description = 'About' + payload;
  }
  for (const id of listReleasePacks()) {
    const { html, title } = renderSiteSnapshot(snapshot(id, hostile));
    assert.equal(title, hostile.name);
    assert.doesNotMatch(html, /<script|<img/i);
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;&quot;'));
  }
});

test('unknown, private, unsupported or incomplete definitions fail closed', () => {
  const cases = [
    (w) => (w.privateWip = 'secret'),
    (w) => (w.pages[0].registrationEnabled = true),
    (w) => (w.pages[0].syntheticSessions = []),
    (w) => (w.items[0].url = 'https://example.org'),
    (w) => (w.nav[0].href = '/'),
    (w) => (w.notice = ' '),
    (w) => (w.format = 'becomuna-website/v1'),
    (w) => {
      w.pages = w.pages.filter((p) => p.id !== 'home');
      w.nav = w.nav.filter((n) => n.id !== 'home');
    },
    (w) => (w.pages[1].items = ['missing']),
    (w) => (w.pages[1].compositionId = 'unknown-composition'),
    (w) => (w.items[1].person = 'missing'),
  ];
  for (const mutate of cases) {
    const website = clone(harbor);
    mutate(website);
    assert.throws(() => renderSiteSnapshot(snapshot('classic', website)));
  }
  // 1.18.0 removed the demonstration fallbacks these pages used to publish.
  for (const page of [
    { id: 'faq', intent: 'information', title: 'FAQ' },
    { id: 'gala', intent: 'campaign', title: 'Gala' },
    { id: 'join', intent: 'landing', title: 'Join' },
  ]) {
    const website = clone(harbor);
    website.pages.push(page);
    const html = renderSiteSnapshot(snapshot('classic', website)).html;
    assert.match(html, new RegExp(page.title));
    assert.doesNotMatch(
      html,
      /Synthetic demonstration content|Frequently asked questions layout|Illustrative invitation|Illustrative community outcome/,
    );
  }
  for (const mutate of [
    (b) => (b.colors.ink = 'red'),
    (b) => (b.colors.shadow = '#000000'),
    (b) => (b.font = 'serif'),
    (b) => (b.typography = 'comic'),
  ]) {
    const tokens = clone(brand);
    mutate(tokens);
    assert.throws(() =>
      renderSiteSnapshot(snapshot('classic', harbor, tokens)),
    );
  }
  assert.throws(() =>
    renderSiteSnapshot({
      ...snapshot('classic'),
      content: { website: harbor, renderedWebsite: '<p>untrusted</p>' },
    }),
  );
});

test('delivery dispatches by exact kind without cross-version fallback', () => {
  const v2 = snapshot('community');
  assert.deepEqual(renderWebsiteSnapshot(v2), renderSiteSnapshot(v2));
  assert.equal(
    renderWebsiteSnapshot({ ...v2, templateContract: { purpose: 'legacy' } }),
    null,
  );
  // A v2 contract with candidate 0.1.0 content cannot downgrade.
  assert.throws(() =>
    renderWebsiteSnapshot({
      ...v2,
      content: { website: { pages: [] }, content: [] },
    }),
  );
  assert.equal(
    fileURLToPath(new URL('./bundle/', import.meta.url)),
    bundleRoot,
  );
});

test('install payload names only exact packs from the pinned release', async () => {
  const { siteReleaseInstallPayload, validateSiteReleasePayload } =
    await import('./site-release.mjs');
  const payload = siteReleaseInstallPayload();
  const approval = {
    manifestSha256: payload.manifestSha256,
    sourceRevision: payload.sourceRevision,
  };
  assert.equal(
    validateSiteReleasePayload(approval, payload.packs).packs.length,
    listReleasePacks().length,
  );
  // Curating a subset is allowed; altering membership identity is not.
  assert.equal(
    validateSiteReleasePayload(approval, payload.packs.slice(0, 2)).packs
      .length,
    2,
  );
  for (const mutate of [
    (p) => (p[0].contract.pack.displayName = 'Renamed'),
    (p) => (p[0].contract.release.fileSha256 = 'd'.repeat(64)),
    (p) => (p[0].code = 'summit'),
    (p) => p.push(p[0]),
    (p) => (p[0].displayName = ''),
  ]) {
    const packs = clone(payload.packs);
    mutate(packs);
    assert.throws(() => validateSiteReleasePayload(approval, packs));
  }
  assert.throws(() =>
    validateSiteReleasePayload(
      { ...approval, sourceRevision: 'e'.repeat(40) },
      payload.packs,
    ),
  );
});

const offeringId = '0f8fad5b-d9cb-469f-a165-70867728950e';
const liveOfferings = {
  appOrigin: 'https://app.becomuna.test',
  timeZone: 'America/Los_Angeles',
  response: {
    items: [
      {
        deploymentId: offeringId,
        title: 'Spreadsheet <fundamentals>',
        description: 'Four guided evenings.',
        creditEligible: true,
        startsAt: '2027-02-03T18:00:00.000Z',
        endsAt: null,
        registrationClosesAt: '2027-01-29T07:00:00.000Z',
        prices: [{ amount: '149.00', currency: 'USD', validTo: null }],
        action: { path: '/discover/' + offeringId },
        entry: { policy: 'open', step: 'purchase', opensAt: null },
      },
      { deploymentId: 'not-a-uuid', title: 'Omitted' },
    ],
  },
};
const harborWithOfferings = {
  ...harbor,
  pages: harbor.pages.map((page) =>
    page.id === 'programs' ? { ...page, offerings: 'open-registration' } : page,
  ),
};

test('live offerings render inside the bound page with one governed action', () => {
  for (const id of listReleasePacks()) {
    const plain = renderSiteSnapshot(snapshot(id, harborWithOfferings));
    assert.equal(plain.offerings, undefined);
    assert.doesNotMatch(plain.html, /class="wt-offer/);
    const live = renderSiteSnapshot(snapshot(id, harborWithOfferings), {
      offerings: liveOfferings,
    });
    assert.deepEqual(live.offerings, { pageIds: ['programs'], count: 1 });
    // Offerings are delivery data: the snapshot identity is unchanged.
    assert.equal(live.definitionDigest, plain.definitionDigest);
    const actions = [
      ...live.html.matchAll(/<a class="wt-btn wt-offer__action"[^>]*>/g),
    ];
    // The Programs entry and the class detail page carry the same action.
    assert.equal(actions.length, 2);
    assert.equal(actions[1][0], actions[0][0]);
    assert.equal(
      actions[0][0],
      '<a class="wt-btn wt-offer__action" href="https://app.becomuna.test/discover/' +
        offeringId +
        '" target="_top" rel="noopener noreferrer" data-activity-action="website.offer.purchase">',
    );
    assert.match(live.html, /Spreadsheet &lt;fundamentals&gt;/);
    assert.match(live.html, /USD 149\.00/);
    assert.match(live.html, /Jan 28, 2027/);
    assert.match(live.html, /Credit eligible/);
    assert.doesNotMatch(live.html, /Omitted/);
  }
});

const pageHtml = (html, id) => {
  const start = html.indexOf(
    '<article class="wt-shell site-page" id="site-page-' + id + '"',
  );
  if (start < 0) return null;
  const next = html.indexOf('<article class="wt-shell site-page"', start + 1);
  return html.slice(start, next < 0 ? undefined : next);
};
const classPage = /id="site-page-offering-[0-9a-f-]+"/g;
const offeringsOf = (count) => ({
  ...liveOfferings,
  response: {
    items: Array.from({ length: count }, (_, index) => {
      const deploymentId =
        '0f8fad5b-d9cb-469f-a165-' + String(index).padStart(12, '0');
      return {
        ...liveOfferings.response.items[0],
        deploymentId,
        title: 'Class ' + index,
        action: { path: '/discover/' + deploymentId },
      };
    }),
  },
});

test('each live offering opens its own class detail page', () => {
  const id = 'offering-' + offeringId;
  for (const pack of listReleasePacks()) {
    const plain = renderSiteSnapshot(snapshot(pack, harborWithOfferings));
    assert.equal(pageHtml(plain.html, id), null);
    const { html } = renderSiteSnapshot(snapshot(pack, harborWithOfferings), {
      offerings: liveOfferings,
    });
    assert.ok(
      pageHtml(html, 'programs').includes(
        'href="about:srcdoc#site-page-' + id + '"',
      ),
      pack,
    );
    const detail = pageHtml(html, id);
    assert.ok(detail, pack);
    assert.match(detail, /data-wt-intent="detail"/);
    assert.equal(detail.match(/<h1\b/g)?.length, 1, pack);
    assert.match(detail, /Spreadsheet &lt;fundamentals&gt;/);
    assert.match(detail, /Four guided evenings\./);
    assert.match(detail, /USD 149\.00/);
    assert.equal(detail.match(/wt-offer__action"/g)?.length, 1, pack);
    // Footers list the site's own pages, not every class.
    for (const [footer] of html.matchAll(/<footer [\s\S]*?<\/footer>/g)) {
      assert.ok(footer.includes('#site-page-programs"'), pack);
      assert.ok(!footer.includes('#site-page-offering-'), pack);
    }
    assert.ok(
      detail.includes('https://app.becomuna.test/discover/' + offeringId),
    );
  }
});

test('a full set of offerings gets a class page each within the bound', () => {
  for (const pack of listReleasePacks()) {
    const { html } = renderSiteSnapshot(snapshot(pack, harborWithOfferings), {
      offerings: offeringsOf(48),
    });
    assert.equal(html.match(classPage)?.length, 48, pack);
    assert.ok(html.length < 1500000, pack + ' ' + html.length);
  }
});

/** A small site with a bound Programs page and any number of other pages. */
const smallSite = (count, description = 'More.') => ({
  format: harbor.format,
  id: harbor.id,
  version: harbor.version,
  name: harbor.name,
  notice: harbor.notice,
  pages: [
    { id: 'home', intent: 'home', title: 'Home' },
    {
      id: 'programs',
      intent: 'collection',
      title: 'Programs',
      offerings: 'open-registration',
    },
    ...Array.from({ length: count }, (_, index) => ({
      id: 'extra-' + index,
      intent: 'editorial',
      title: 'Extra ' + index,
      description,
    })),
  ],
  nav: [{ id: 'home' }, { id: 'programs' }],
});
const renderSmall = (website, count) =>
  renderSiteSnapshot(snapshot('classic', website), {
    offerings: offeringsOf(count),
  }).html;

test('class pages never displace or break the pages a site authored', () => {
  // A page that already uses the id keeps it.
  const taken = smallSite(1);
  taken.pages.at(-1).id = 'offering-' + offeringId;
  const { html } = renderSiteSnapshot(snapshot('classic', taken), {
    offerings: liveOfferings,
  });
  assert.match(pageHtml(html, 'offering-' + offeringId), /Extra 0/);
  assert.match(pageHtml(html, 'programs'), /wt-offer__action"/);
});

test('a large site keeps its own pages and offers, then what class pages fit', () => {
  const plain = (pages) =>
    renderSiteSnapshot(snapshot('classic', smallSite(pages))).html.length;
  let pages = 60;
  while (plain(pages + 1) < 1350000) pages += 1;
  const html = renderSmall(smallSite(pages), 48);
  const classes = html.match(classPage)?.length ?? 0;
  assert.ok(classes > 0 && classes < 48, String(classes));
  assert.ok(html.length <= 1500000);
  assert.ok(pageHtml(html, 'extra-' + (pages - 1)));
  const programs = pageHtml(html, 'programs');
  assert.equal(programs.match(/wt-offer__action"/g)?.length, 48);
  // The earliest offerings keep their pages; the rest link nowhere new.
  assert.equal(
    programs.match(/href="about:srcdoc#site-page-offering-/g)?.length,
    classes,
  );
  assert.match(html, /id="site-page-offering-[0-9a-f-]*0000"/);
});

test('a program shows its own way in, or its state when nobody can enter', () => {
  const rows = [
    ['apply', 'admission', 'apply', 'Apply'],
    ['ask_for_place', 'approval', 'request', 'Ask for a place'],
    ['join_waitlist', 'open', 'waitlist', 'Join the waitlist'],
    ['register', 'open', 'register', 'Register'],
    ['closed', 'open', 'details', 'See details'],
  ];
  const offerings = offeringsOf(rows.length);
  offerings.response.items.forEach((item, index) => {
    const [step, policy] = rows[index];
    item.entry = { policy, step, opensAt: null };
  });
  for (const pack of listReleasePacks()) {
    const { html } = renderSiteSnapshot(snapshot(pack, harborWithOfferings), {
      offerings,
    });
    const programs = pageHtml(html, 'programs');
    for (const [, , kind, label] of rows) {
      assert.match(
        programs,
        new RegExp(
          'data-activity-action="website\\.offer\\.' +
            kind +
            '">' +
            label +
            '<',
        ),
        pack,
      );
    }
    assert.match(programs, /<dt>Registration<\/dt><dd>Closed<\/dd>/, pack);
    assert.match(programs, /<dt>Applications close<\/dt>/, pack);
  }
});

test('a website without a notice publishes none, and names itself once', () => {
  const website = clone(harbor);
  delete website.notice;
  website.pages[0].title = website.name;
  const { html } = renderSiteSnapshot(snapshot('classic', website));
  assert.doesNotMatch(html, /Synthetic demonstration content/);
  assert.ok(!html.includes(website.name + ' · ' + website.name));
  assert.match(html, /data-activity-target="home"[^>]*>Home</);
});

test('offerings without a bound page, or for an unbound site, change nothing', () => {
  const plain = renderSiteSnapshot(snapshot('classic'));
  const live = renderSiteSnapshot(snapshot('classic'), {
    offerings: liveOfferings,
  });
  assert.equal(live.html, plain.html);
  assert.equal(live.offerings, undefined);
});

test('tenants cannot author offers, links or other bindings', () => {
  const withOffer = clone(harbor);
  withOffer.items[0].offer = {
    facts: [],
    action: { kind: 'purchase', href: 'https://evil.test/discover/x' },
  };
  assert.throws(() => renderSiteSnapshot(snapshot('classic', withOffer)));
  const otherBinding = clone(harborWithOfferings);
  otherBinding.pages[1].offerings = 'all';
  assert.throws(
    () => renderSiteSnapshot(snapshot('classic', otherBinding)),
    /offerings binding/,
  );
  for (const appOrigin of [
    'http://app.becomuna.test',
    'https://app.becomuna.test/path',
    'https://user@app.becomuna.test',
  ]) {
    assert.throws(() =>
      renderSiteSnapshot(snapshot('classic', harborWithOfferings), {
        offerings: { ...liveOfferings, appOrigin },
      }),
    );
  }
});

test('forms, search and calendars work on host pages and say so elsewhere', () => {
  for (const pack of listReleasePacks()) {
    const website = clone(harbor);
    website.pages.push(
      { id: 'apply', intent: 'form', title: 'Apply & ask' },
      { id: 'find', intent: 'search', title: 'Find' },
      { id: 'dates', intent: 'schedule', title: 'Dates' },
    );
    const { html } = renderSiteSnapshot(snapshot(pack, website));
    assert.equal(
      html.match(/This page works on the published website\./g)?.length,
      3,
      pack,
    );
    assert.ok(html.includes('>Apply &amp; ask</h1>'), pack);
    assert.doesNotMatch(html, /<(?:form|input|textarea|select)\b/, pack);
    const definition = bindHostSnapshot(snapshot(pack, website));
    const render = (pageId, hostBindings) =>
      renderHostPage({
        ...definition,
        visibility: 'published',
        publicationId: 'publication-1',
        pageId,
        pageBase: '/public/websites/harbor--main/pages',
        hostOrigin: 'https://app.example.test',
        ...(hostBindings ? { hostBindings } : {}),
      }).html;
    assert.match(render('find'), /type="search"/, pack);
    assert.doesNotMatch(render('apply'), /type="submit"/, pack);
    const home = render('home');
    assert.ok(home.includes('/public/websites/harbor--main/pages/find'), pack);
    assert.doesNotMatch(home, /about:srcdoc|<script/, pack);
  }
});
