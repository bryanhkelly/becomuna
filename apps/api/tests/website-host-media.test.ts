import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildInstalledSiteContract } from '../../../packages/website-renderer/site-renderer.mjs';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Database } from '../src/foundation/database.js';
import { createR2Storage } from '../src/modules/files/storage.js';
import type { SiteMediaObject } from '../src/modules/launch/contracts.js';
import {
  createHostMediaPlacements,
  placementTarget,
} from '../src/modules/launch/host-media-placement.js';

// The app as production composes it: its own renderer, signer and routes.
// Only the database answers and the storage provider's network are synthetic.
const id = (suffix: number) =>
  '00000000-0000-4000-8000-' + String(suffix).padStart(12, '0');
const origin = 'https://public.example';
const harbor = 'harbor--main';
const summit = 'summit--main';

function picture(width: number, height: number) {
  const bytes = Buffer.alloc(40);
  bytes.write('89504e470d0a1a0a0000000d49484452', 'hex');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}
function asset(
  suffix: number,
  organizationId: string,
  bytes: Buffer,
  purpose = 'hero',
): SiteMediaObject & { bytes: Buffer } {
  return {
    source: 'website',
    purpose,
    assetId: id(suffix),
    organizationId,
    contentType: 'image/png',
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes,
  };
}
type Asset = ReturnType<typeof asset>;
type Publication = { id: string; media: Asset[] };

const website = {
  format: 'website-templates-website/v1',
  id: 'harbor',
  version: '1.0.0',
  name: 'Harbor School',
  notice: 'Classes are confirmed each term.',
  items: [{ id: 'welcome', kind: 'article', title: 'Welcome aboard' }],
  pages: [
    { id: 'home', intent: 'home', title: 'Welcome', items: ['welcome'] },
    { id: 'ask', intent: 'form', title: 'Ask us' },
  ],
  nav: [{ id: 'home' }, { id: 'ask' }],
};

/** Answers with the current publication only, as the database function does. */
function publications(
  current: Record<string, Publication | undefined>,
  submitted: unknown[][] = [],
): Database {
  const answer = (text: string, values: readonly unknown[]): unknown[] => {
    if (text.includes('ws06_resolve_public_website_with_media')) {
      const found = current[String(values[0])];
      return found
        ? [
            {
              website_id: id(5),
              publication_id: found.id,
              revision_id: id(6),
              revision: 1,
              template_contract: buildInstalledSiteContract('community'),
              brand_tokens: {
                format: 'website-templates-brand/v1',
                id: 'harbor',
                version: '1.0.0',
                typography: 'humanist-sans',
                colors: {
                  ink: '#1b2a33',
                  canvas: '#ffffff',
                  accent: '#0b5c7a',
                },
              },
              content: { website },
              published_at: new Date(),
              media: found.media.map((item) => ({ ...item, bytes: undefined })),
            },
          ]
        : [];
    }
    if (text.includes('public_website_time_zone'))
      return [{ time_zone: 'UTC' }];
    if (text.includes('list_public_website_inquiry_forms'))
      return [
        {
          form_id: id(2),
          version_id: id(3),
          kind: 'inquiry',
          consent_text: 'We use this to reply.',
        },
      ];
    if (text.includes('submit_public_website_inquiry')) {
      submitted.push([...values]);
      return [{ id: values[0], submitted_at: new Date() }];
    }
    if (/public_website_(?:offerings|events)/.test(text)) return [];
    throw Error('Unexpected query: ' + text);
  };
  return {
    run: (_options, work) =>
      work({
        query: (text, values = []) =>
          Promise.resolve({ rows: answer(text, values) } as never),
      }),
    readiness: () => Promise.resolve({ ok: true }),
    close: () => Promise.resolve(),
  };
}

const settings = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'fatal',
  PUBLIC_APP_ORIGIN: origin,
};
const config = loadConfig(settings);
const storage = () =>
  createR2Storage({
    accountId: 'a'.repeat(32),
    bucket: 'test-private',
    accessKeyId: 'test-key',
    secretAccessKey: 'test-secret',
    namespace: 'isolated-test',
  });

/** The storage provider: holds these objects and records what was read. */
function provider(t: TestContext, held: Asset[]) {
  const reads: string[] = [];
  const state = { down: false };
  t.mock.method(globalThis, 'fetch', (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    assert.match(url.hostname, /\.r2\.cloudflarestorage\.com$/);
    const key = url.pathname.replace('/test-private/isolated-test/', '');
    reads.push(key);
    if (state.down) return Promise.reject(new Error('storage is down'));
    const found = held.find(
      (item) => key === `assets/${item.organizationId}/${item.assetId}`,
    );
    return Promise.resolve(
      found
        ? new Response(new Uint8Array(found.bytes), {
            headers: {
              'content-type': found.contentType,
              'content-length': String(found.size),
            },
          })
        : new Response(null, { status: 404 }),
    );
  });
  return { reads, state };
}
const address = (hostname: string, item: Asset) =>
  `/public/websites/${hostname}/media/${item.assetId}/${item.sha256}`;
const home = (hostname: string) => `/public/websites/${hostname}/pages/home`;

void test('a published picture is drawn on its page and served from private storage', async (t) => {
  const hero = asset(10, id(100), picture(640, 480));
  const { reads } = provider(t, [hero]);
  const app = await createApp(config, {
    database: publications({ [harbor]: { id: id(1), media: [hero] } }),
    fileStorage: storage(),
  });
  t.after(() => app.close());
  const page = await app.inject(home(harbor));
  assert.equal(page.statusCode, 200);
  assert.match(
    page.body,
    new RegExp(
      `<img[^>]+src="${address(harbor, hero)}" width="640" height="480"`,
    ),
  );
  assert.match(
    String(page.headers['content-security-policy']),
    /img-src 'self'/,
  );
  assert.doesNotMatch(page.body, /cloudflarestorage|X-Amz|assets\//);
  const image = await app.inject(address(harbor, hero));
  assert.equal(image.statusCode, 200);
  assert.equal(image.headers['content-type'], 'image/png');
  assert.equal(image.headers['cache-control'], 'no-store');
  assert.equal(image.headers['x-content-type-options'], 'nosniff');
  assert.deepEqual(image.rawPayload, hero.bytes);
  // The size is measured once; the picture itself is read for each request.
  await app.inject(home(harbor));
  assert.deepEqual(
    reads,
    Array(2).fill(`assets/${hero.organizationId}/${hero.assetId}`),
  );
});

void test('a draft picture and an unpublished website have no public address', async (t) => {
  const draft = asset(11, id(100), picture(10, 10));
  const hero = asset(10, id(100), picture(640, 480));
  const { reads } = provider(t, [draft, hero]);
  const current: Record<string, Publication | undefined> = {
    [harbor]: { id: id(1), media: [hero] },
  };
  const app = await createApp(config, {
    database: publications(current),
    fileStorage: storage(),
  });
  t.after(() => app.close());
  assert.equal((await app.inject(address(harbor, draft))).statusCode, 404);
  assert.equal(
    (
      await app.inject(
        `/public/websites/${harbor}/media/${hero.assetId}/${draft.sha256}`,
      )
    ).statusCode,
    404,
  );
  assert.equal(reads.length, 0);
  assert.equal((await app.inject(address(harbor, hero))).statusCode, 200);
  delete current[harbor];
  assert.equal((await app.inject(address(harbor, hero))).statusCode, 404);
  assert.equal((await app.inject(home(harbor))).statusCode, 404);
  assert.equal(reads.length, 1);
});

void test('a replaced or revoked picture stops being served at once', async (t) => {
  const before = asset(10, id(100), picture(640, 480));
  const after = asset(12, id(100), picture(800, 600));
  provider(t, [before, after]);
  const current: Record<string, Publication> = {
    [harbor]: { id: id(1), media: [before] },
  };
  const app = await createApp(config, {
    database: publications(current),
    fileStorage: storage(),
  });
  t.after(() => app.close());
  assert.equal((await app.inject(address(harbor, before))).statusCode, 200);
  assert.ok((await app.inject(home(harbor))).body.includes(before.assetId));
  current[harbor] = { id: id(8), media: [after] };
  assert.equal((await app.inject(address(harbor, before))).statusCode, 404);
  assert.equal((await app.inject(address(harbor, after))).statusCode, 200);
  const page = await app.inject(home(harbor));
  assert.ok(page.body.includes(after.assetId));
  assert.ok(!page.body.includes(before.assetId));
  // The database leaves out an asset that is no longer verified.
  current[harbor] = { id: id(8), media: [] };
  assert.equal((await app.inject(address(harbor, after))).statusCode, 404);
  assert.doesNotMatch((await app.inject(home(harbor))).body, /<img/);
});

void test("one website cannot reach another organization's picture", async (t) => {
  const ours = asset(10, id(100), picture(640, 480));
  const theirs = asset(20, id(200), picture(320, 200));
  const { reads } = provider(t, [ours, theirs]);
  const app = await createApp(config, {
    database: publications({
      [harbor]: { id: id(1), media: [ours] },
      [summit]: { id: id(9), media: [theirs] },
    }),
    fileStorage: storage(),
  });
  t.after(() => app.close());
  assert.equal((await app.inject(address(summit, ours))).statusCode, 404);
  assert.equal((await app.inject(address(harbor, theirs))).statusCode, 404);
  assert.equal(reads.length, 0);
  assert.ok(!(await app.inject(home(harbor))).body.includes(theirs.assetId));
  assert.equal((await app.inject(address(summit, theirs))).statusCode, 200);
  assert.ok(!reads.includes(`assets/${id(200)}/${ours.assetId}`));
});

void test('pages open without pictures when storage is missing or down', async (t) => {
  const hero = asset(10, id(100), picture(640, 480));
  const { reads, state } = provider(t, [hero]);
  state.down = true;
  const database = publications({ [harbor]: { id: id(1), media: [hero] } });
  const without = await createApp(config, { database });
  t.after(() => without.close());
  const plain = await without.inject(home(harbor));
  assert.equal(plain.statusCode, 200);
  assert.doesNotMatch(plain.body, /<img/);
  assert.equal((await without.inject(address(harbor, hero))).statusCode, 404);
  assert.equal((await without.inject('/api/v1/health/ready')).statusCode, 200);
  assert.equal(reads.length, 0);

  const down = await createApp(config, { database, fileStorage: storage() });
  t.after(() => down.close());
  const page = await down.inject(home(harbor));
  assert.equal(page.statusCode, 200);
  assert.doesNotMatch(page.body, /<img/);
  assert.equal((await down.inject(address(harbor, hero))).statusCode, 503);
});

void test('a purpose names its place, and only a place on this website is filled', async () => {
  assert.deepEqual(placementTarget('hero'), { role: 'hero', page: 'home' });
  assert.deepEqual(placementTarget('band_page_about-us'), {
    role: 'band',
    page: 'about-us',
  });
  assert.deepEqual(placementTarget('portrait_item_kai'), {
    role: 'portrait',
    item: 'kai',
  });
  for (const other of [
    'logo',
    'card',
    'card_page_home',
    'hero_page_',
    'hero_item_a_b',
    'poster_page_home',
  ])
    assert.equal(placementTarget(other), undefined, other);

  const plain = asset(10, id(100), picture(64, 48));
  const named = asset(11, id(100), picture(32, 24), 'hero_page_home');
  let now = 0;
  let broken = true;
  let reads = 0;
  const place = createHostMediaPlacements(
    (item) => {
      reads++;
      return broken
        ? Promise.reject(new Error('down'))
        : Promise.resolve({ bytes: (item as Asset).bytes });
    },
    { now: () => now },
  );
  const site = {
    id: 'harbor',
    pages: website.pages,
    items: website.items,
  };
  const media = [
    named,
    plain,
    asset(12, id(100), picture(9000, 10), 'band_page_home'),
    asset(13, id(100), Buffer.from('not a picture'), 'editorial_page_home'),
    asset(14, id(100), picture(8, 8), 'card_item_missing'),
    {
      ...asset(15, id(100), picture(7, 7), 'detail_page_home'),
      source: 'brand' as const,
    },
  ];
  assert.deepEqual(await place(media, site, 'home'), []);
  assert.equal(reads, 3);
  // A failure is not retried on every visit, then it is.
  assert.deepEqual(await place(media, site, 'home'), []);
  assert.equal(reads, 3);
  now = 30_001;
  broken = false;
  assert.deepEqual(await place(media, site, 'home'), [
    {
      role: 'hero',
      page: 'home',
      width: 32,
      height: 24,
      assetId: named.assetId,
      sha256: named.sha256,
      alt: '',
    },
  ]);
  assert.deepEqual(await place(media, site, 'ask'), []);
});

void test('a slow picture does not hold its page', async () => {
  const hero = asset(10, id(100), picture(64, 48));
  let finish: (value: { bytes: Buffer }) => void = () => undefined;
  const place = createHostMediaPlacements(
    () => new Promise((resolve) => (finish = resolve)),
    { waitMs: 5 },
  );
  assert.deepEqual(await place([hero], website, 'home'), []);
  finish(hero);
  assert.equal((await place([hero], website, 'home')).length, 1);
});

const visitor = { name: 'Ana', email: 'ana@example.org', message: 'Hello' };
async function openForm(app: Awaited<ReturnType<typeof createApp>>) {
  const page = await app.inject(`/public/websites/${harbor}/pages/ask`);
  const token = /name="submissionToken" value="([^"]+)"/.exec(page.body)?.[1];
  assert.ok(token);
  return token;
}
const send = (
  app: Awaited<ReturnType<typeof createApp>>,
  submissionToken: string,
  hostname = harbor,
) =>
  app.inject({
    method: 'POST',
    url: `/public/websites/${hostname}/inquiries`,
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams({ submissionToken, ...visitor }).toString(),
  });

void test('with a configured secret an open form survives a restart, still bound to its publication, site and time', async (t) => {
  const submitted: unknown[][] = [];
  const current: Record<string, Publication> = {
    [harbor]: { id: id(1), media: [] },
    [summit]: { id: id(9), media: [] },
  };
  const secret = 'configured-secret-'.padEnd(40, 'x');
  const start = async (environment: Record<string, string>) => {
    const app = await createApp(loadConfig({ ...settings, ...environment }), {
      database: publications(current, submitted),
    });
    t.after(() => app.close());
    return app;
  };
  const configured = { WEBSITE_INQUIRY_SECRET: secret };
  const token = await openForm(await start(configured));
  const restarted = await start(configured);
  assert.equal((await send(restarted, token)).statusCode, 200);
  assert.equal((await send(await start(configured), token)).statusCode, 200);
  // The same form sent twice, on either side of a restart, is one inquiry.
  assert.equal(submitted.length, 2);
  assert.deepEqual(submitted[0], submitted[1]);

  assert.equal((await send(restarted, token, summit)).statusCode, 400);
  const rotated = await start({ WEBSITE_INQUIRY_SECRET: 'y'.repeat(40) });
  assert.equal((await send(rotated, token)).statusCode, 400);
  const { now } = Date;
  const clock = t.mock.method(Date, 'now', () => now() + 16 * 60_000);
  assert.equal((await send(await start(configured), token)).statusCode, 400);
  clock.mock.restore();
  current[harbor] = { id: id(8), media: [] };
  assert.equal((await send(restarted, token)).statusCode, 400);
  assert.equal(submitted.length, 2);

  // Without one, each start has its own key.
  const open = await openForm(await start({}));
  assert.equal((await send(await start({}), open)).statusCode, 400);
});

void test('a missing inquiry secret is reported without failing readiness or logging a value', async (t) => {
  const secret = 'never-print-this-secret-'.padEnd(40, 'z');
  const state = async (environment: Record<string, string>) => {
    const app = await createApp(loadConfig({ ...settings, ...environment }), {
      database: publications({}),
    });
    t.after(() => app.close());
    const ready = await app.inject('/api/v1/health/ready');
    assert.equal(ready.statusCode, 200);
    assert.ok(!ready.body.includes(secret));
    return ready
      .json<{ dependencies: { name: string; state: string }[] }>()
      .dependencies.find(({ name }) => name === 'website_inquiry_secret')
      ?.state;
  };
  assert.equal(await state({}), 'not_configured');
  assert.equal(await state({ WEBSITE_INQUIRY_SECRET: secret }), 'configured');

  // The log goes to the process's own output, so it is read from outside.
  const log = async (value: string) =>
    (
      await promisify(execFile)(
        process.execPath,
        [
          '--import',
          'tsx',
          '--input-type=module',
          '-e',
          `const { createApp } = await import('./src/app.ts');
           const { loadConfig } = await import('./src/config.ts');
           const app = await createApp(loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'warn', WEBSITE_INQUIRY_SECRET: process.env.TEST_SECRET }));
           await app.close();`,
        ],
        {
          cwd: fileURLToPath(new URL('..', import.meta.url)),
          env: { ...process.env, TEST_SECRET: value },
        },
      )
    ).stdout;
  assert.match(await log(''), /WEBSITE_INQUIRY_SECRET is not set/);
  const quiet = await log(secret);
  assert.doesNotMatch(quiet, /WEBSITE_INQUIRY_SECRET/);
  assert.ok(!quiet.includes(secret));
});
