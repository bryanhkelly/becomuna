import assert from 'node:assert/strict';
import { test } from 'node:test';
import type {
  Database,
  TransactionOptions,
} from '../src/foundation/database.js';
import type { HostRenderInput } from '../src/modules/launch/host-page-delivery.js';
import Fastify from 'fastify';
import { buildInstalledSiteContract } from '../../../packages/website-renderer/site-renderer.mjs';
import {
  registerWebsiteHostRoutes,
  type WebsiteHostLimits,
} from '../src/modules/launch/host-routes.js';
import { createWebsiteHost } from '../src/website-host.js';

const hostname = 'school--campus';
const id = (suffix: number) =>
  '00000000-0000-4000-8000-' + String(suffix).padStart(12, '0');
const publication = id(1);
const form = id(2);
const version = id(3);
const asset = id(4);
const sha256 = 'a'.repeat(64);
const origin = 'https://public.example';

void test('the website host uses the canonical scoped database queries and SIS receipt command', async () => {
  const calls: {
    options: TransactionOptions;
    text: string;
    values: readonly unknown[];
  }[] = [];
  let publicationId = publication;
  const database: Database = {
    run(options, work) {
      return work({
        query(text, values = []) {
          calls.push({ options, text, values });
          let rows: unknown[];
          if (text.includes('ws06_resolve_public_website_with_media')) {
            rows = [
              {
                website_id: id(5),
                publication_id: publicationId,
                revision_id: id(6),
                revision: 1,
                template_contract: {},
                brand_tokens: {},
                content: {},
                published_at: new Date(),
                media: [
                  {
                    source: 'website',
                    purpose: 'hero',
                    organizationId: id(7),
                    assetId: asset,
                    contentType: 'image/png',
                    sha256,
                    size: 68,
                  },
                ],
              },
            ];
          } else if (text.includes('public_website_time_zone')) {
            rows = [{ time_zone: 'UTC' }];
          } else if (
            text.includes('public_website_offerings') ||
            text.includes('public_website_events')
          ) {
            rows = [];
          } else if (text.includes('list_public_website_inquiry_forms')) {
            rows = [
              {
                form_id: form,
                version_id: version,
                kind: 'inquiry',
                consent_text: 'Consent',
              },
            ];
          } else if (text.includes('submit_public_website_inquiry')) {
            rows = [
              { id: values[0], submitted_at: new Date('2027-01-01T00:00:00Z') },
            ];
          } else {
            throw Error('Unexpected query: ' + text);
          }
          return Promise.resolve({ rows } as never);
        },
      });
    },
    readiness: () => Promise.resolve({ ok: true }),
    close: () => Promise.resolve(),
  };
  const rendered: HostRenderInput[] = [];
  const candidate = createWebsiteHost(database, {
    publicAppOrigin: origin,
    inquirySecret: 'x'.repeat(32),
    signMedia: () => {
      throw Error('An unauthorized media lookup must not sign');
    },
    renderer: {
      bindSnapshot: () => ({
        pack: {},
        brand: {},
        website: {
          id: 'site',
          pages: [{ id: 'form', intent: 'form', title: 'Inquiry' }],
        },
      }),
      bindOfferings: () => [],
      render: (input) => {
        rendered.push(input);
        return { html: '<!DOCTYPE html>' };
      },
      placements: () =>
        Promise.resolve([
          {
            assetId: asset,
            sha256,
            page: 'form',
            role: 'hero',
            width: 1,
            height: 1,
            alt: 'Authorized asset',
          },
          {
            assetId: id(999),
            sha256,
            page: 'form',
            role: 'card',
            width: 1,
            height: 1,
            alt: 'Unauthorized asset',
          },
        ]),
    },
  });
  await candidate.publicPage(hostname, 'form', origin);
  assert.ok(
    calls
      .slice(0, 4)
      .every(
        (call) =>
          call.options.readOnly && call.options.isolation === 'serializable',
      ),
  );
  assert.ok(calls.slice(0, 4).every((call) => call.values[0] === hostname));
  const token = rendered[0]?.hostBindings?.inquiries?.[0]?.submissionToken;
  assert.ok(token);
  assert.equal(rendered[0]?.hostBindings?.media?.length, 1);
  assert.equal(
    rendered[0]?.hostBindings?.media?.[0]?.src,
    '/public/websites/' + hostname + '/media/' + asset + '/' + sha256,
  );
  const body = new URLSearchParams({
    submissionToken: token,
    name: 'Visitor',
    email: 'visitor@example.org',
    message: 'Interested',
  }).toString();
  const receipt = await candidate.submitInquiry(hostname, body);
  assert.deepEqual(await candidate.submitInquiry(hostname, body), receipt);
  const writes = calls.filter((call) => !call.options.readOnly);
  assert.equal(writes.length, 2);
  assert.match(writes[0]?.text ?? '', /submit_public_website_inquiry/);
  assert.deepEqual(writes[0]?.values, writes[1]?.values);
  assert.deepEqual(writes[0]?.values.slice(1), [
    hostname,
    form,
    version,
    'Visitor',
    'visitor@example.org',
    'Interested',
  ]);
  const readsBeforeMedia = calls.length;
  await assert.rejects(
    candidate.publicMedia(hostname, id(999), sha256),
    /unavailable/,
  );
  assert.equal(calls.length - readsBeforeMedia, 1);
  assert.match(
    calls.at(-1)?.text ?? '',
    /ws06_resolve_public_website_with_media/,
  );
  publicationId = id(8);
  await assert.rejects(candidate.submitInquiry(hostname, body));
  assert.equal(calls.filter((call) => !call.options.readOnly).length, 2);
});

const page = (id: string, intent: string, title: string, extra = {}) => ({
  id,
  intent,
  title,
  ...extra,
});
/** A published website of the pinned release, read as the database returns it. */
function publishedDatabase(contract: unknown, submitted: unknown[][] = []) {
  const answer = (text: string, values: readonly unknown[]): unknown[] => {
    if (text.includes('ws06_resolve_public_website_with_media'))
      return values[0] === hostname
        ? [
            {
              website_id: id(5),
              publication_id: publication,
              revision_id: id(6),
              revision: 1,
              template_contract: contract,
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
              content: {
                website: {
                  format: 'website-templates-website/v1',
                  id: 'harbor',
                  version: '1.0.0',
                  name: 'Harbor School',
                  notice: 'Classes are confirmed each term.',
                  items: [
                    {
                      id: 'welcome',
                      kind: 'article',
                      title: 'Boats and <books>',
                      summary: 'Learn by the water.',
                    },
                  ],
                  pages: [
                    page('home', 'home', 'Welcome', { items: ['welcome'] }),
                    page('classes', 'collection', 'Classes', {
                      items: [],
                      offerings: 'open-registration',
                    }),
                    page('ask', 'form', 'Ask us'),
                    page('find', 'search', 'Search'),
                    page('calendar', 'schedule', 'Calendar'),
                  ],
                  nav: [{ id: 'home' }, { id: 'classes' }, { id: 'ask' }],
                },
              },
              published_at: new Date(),
              media: [],
            },
          ]
        : [];
    if (text.includes('to_regprocedure')) return [{ available: true }];
    if (text.includes('public_program_steps'))
      return [
        {
          deployment_id: id(20),
          policy: 'open',
          step: 'register',
          opens_at: null,
          closes_at: null,
        },
      ];
    if (text.includes('public_website_time_zone'))
      return [{ time_zone: 'UTC' }];
    if (text.includes('public_website_offerings'))
      return [
        {
          deployment_id: id(20),
          title: 'Sailing',
          description: 'Knots and wind.',
          credit_eligible: false,
          starts_at: null,
          ends_at: null,
          registration_closes_at: null,
          prices: [],
          action: 'register',
        },
      ];
    if (text.includes('public_website_events'))
      return [
        {
          event_id: id(21),
          title: 'Open evening',
          description: null,
          event_state: 'scheduled',
          purpose: 'community',
          site_name: null,
          starts_at: new Date('2027-06-01T18:00:00Z'),
          ends_at: new Date('2027-06-01T19:00:00Z'),
          timezone: 'UTC',
        },
      ];
    if (text.includes('list_public_website_inquiry_forms'))
      return [
        {
          form_id: form,
          version_id: version,
          kind: 'inquiry',
          consent_text: 'We use this to reply.',
        },
      ];
    if (text.includes('submit_public_website_inquiry')) {
      submitted.push([...values]);
      return [{ id: values[0], submitted_at: new Date() }];
    }
    throw Error('Unexpected query: ' + text);
  };
  const database: Database = {
    run: (_options, work) =>
      work({
        query: (text, values = []) =>
          Promise.resolve({ rows: answer(text, values) } as never),
      }),
    readiness: () => Promise.resolve({ ok: true }),
    close: () => Promise.resolve(),
  };
  return database;
}

async function hostServer(
  contract: unknown,
  submitted: unknown[][] = [],
  limits?: WebsiteHostLimits,
) {
  const app = Fastify();
  await registerWebsiteHostRoutes(
    app,
    createWebsiteHost(publishedDatabase(contract, submitted), {
      publicAppOrigin: origin,
    }),
    origin,
    limits,
  );
  const base = '/public/websites/' + hostname;
  return { app, base, open: (path: string) => app.inject(base + path) };
}

void test('visitors open pages, search, read the calendar and send an inquiry', async () => {
  const submitted: unknown[][] = [];
  const { app, base, open } = await hostServer(
    buildInstalledSiteContract('community'),
    submitted,
  );
  const home = await open('/pages/home');
  assert.equal(home.statusCode, 200);
  assert.match(home.headers['content-type'] ?? '', /^text\/html/);
  assert.match(
    String(home.headers['content-security-policy']),
    /default-src 'none'/,
  );
  assert.ok(home.body.includes('Boats and &lt;books&gt;'));
  assert.ok(
    home.body.includes(`rel="canonical" href="${origin}${base}/pages/home"`),
  );
  assert.ok(home.body.includes(`href="${base}/pages/ask"`));
  assert.doesNotMatch(home.body, /<script/i);

  const classes = await open('/pages/classes');
  assert.ok(classes.body.includes('Sailing'));
  assert.ok(classes.body.includes(`${origin}/discover/${id(20)}`));
  const sailing = await open(`/pages/offering-${id(20)}`);
  assert.equal(sailing.statusCode, 200);
  assert.match((await open('/pages/calendar')).body, /Open evening/);
  assert.match((await open('/pages/find?q=boats')).body, /Boats and &lt;books/);
  assert.equal(
    (await open('/pages/find?q=' + 'a'.repeat(161))).statusCode,
    404,
  );

  const ask = await open('/pages/ask');
  assert.ok(ask.body.includes('We use this to reply.'));
  assert.ok(ask.body.includes(`action="${base}/inquiries"`));
  const token = /name="submissionToken" value="([^"]+)"/.exec(ask.body)?.[1];
  assert.ok(token);
  const send = (fields: Record<string, string>) =>
    app.inject({
      method: 'POST',
      url: base + '/inquiries',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams(fields).toString(),
    });
  const visitor = { name: 'Ana', email: 'ana@example.org', message: 'Hello' };
  const sent = await send({ submissionToken: token, ...visitor });
  assert.equal(sent.statusCode, 200);
  assert.match(sent.body, /Your message was sent/);
  assert.deepEqual(submitted[0]?.slice(1), [
    hostname,
    form,
    version,
    ...Object.values(visitor),
  ]);
  const refused = await send({ submissionToken: 'b'.repeat(64), ...visitor });
  assert.equal(refused.statusCode, 400);
  assert.match(refused.body, /was not sent/);
  assert.equal(submitted.length, 1);
  const json = await app.inject({
    method: 'POST',
    url: base + '/inquiries',
    payload: { submissionToken: token, ...visitor },
  });
  assert.equal(json.statusCode, 415);
  await app.close();
});

void test('unknown websites, pages and templates are plain not found pages', async () => {
  const { app, open } = await hostServer(
    buildInstalledSiteContract('community'),
  );
  assert.equal((await open('/pages/missing')).statusCode, 404);
  for (const other of ['other--school', 'x', '%3Cscript%3E.example']) {
    const answer = await app.inject(`/public/websites/${other}/pages/home`);
    assert.equal(answer.statusCode, 404, other);
    assert.match(answer.body, /This page is unavailable/);
    assert.doesNotMatch(answer.body, /<script/i);
  }
  await app.close();
  const legacy = await hostServer({ kind: 'legacy' });
  assert.equal((await legacy.open('/pages/home')).statusCode, 404);
  await legacy.app.close();
});

void test('one busy website is limited without closing another', async () => {
  const { app, open } = await hostServer(
    buildInstalledSiteContract('community'),
    [],
    { pages: 2, inquiries: 1, total: 5, media: 1, mediaTotal: 9 },
  );
  await open('/pages/home');
  await open('/pages/home');
  const limited = await open('/pages/home');
  assert.equal(limited.statusCode, 429);
  assert.ok(Number(limited.headers['retry-after']) > 0);
  // Pictures are counted apart from pages.
  const picture = '/media/' + asset + '/' + sha256;
  assert.equal((await open(picture)).statusCode, 404);
  assert.equal((await open(picture)).statusCode, 429);
  const other = '/public/websites/other--school/pages/home';
  assert.equal((await app.inject(other)).statusCode, 404);
  await app.close();
});
