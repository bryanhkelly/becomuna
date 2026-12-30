import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath, URL, URLSearchParams } from 'node:url';
import { chromium } from 'playwright';
import { renderEmbeddedSite } from './renderer.mjs';
import {
  bindHostSnapshot,
  buildInstalledSiteContract,
  bundleRoot,
  listReleasePacks,
  renderHostPage,
  renderSiteSnapshot,
} from './site-renderer.mjs';

const build = fileURLToPath(new URL('./build.mjs', import.meta.url));
const { packs, fixtures } = JSON.parse(
  readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'),
);

test('exported public pages render and navigate across packs, sites and widths', async () => {
  const output = mkdtempSync(join(tmpdir(), 'becomuna-renderer-browser-'));
  let browser;
  let server;
  try {
    execFileSync(process.execPath, [build, output]);
    let active;
    server = createServer((request, response) => {
      // Serve only the declared routes of this fixture. No runtime app,
      // fallback routing, database, or external network.
      const route = active?.fixture.website.pages.find(
        (page) => page.slug === request.url,
      );
      if (!route) {
        response.writeHead(404).end();
        return;
      }
      const name =
        [active.fixture.website.id, active.pack.id, route.id].join('-') +
        '.html';
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(readFileSync(join(output, name)));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    const external = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await context.route('**/*', async (route) => {
      if (new URL(route.request().url()).origin !== base) {
        external.push(route.request().url());
        await route.abort();
      } else {
        await route.continue();
      }
    });
    let inspected = 0;
    for (const fixture of fixtures) {
      for (const pack of packs) {
        active = { fixture, pack };
        for (const width of [320, 768, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          for (const definition of fixture.website.pages) {
            const response = await page.goto(base + definition.slug);
            assert.equal(response.status(), 200);
            assert.equal(await page.locator('main').count(), 1);
            assert.equal(await page.locator('main h1').count(), 1);
            assert.equal(
              await page.locator('main h1').textContent(),
              definition.title,
            );
            assert.equal(
              await page.title(),
              definition.title + ' | ' + fixture.website.name,
            );
            assert.equal(
              await page.locator('nav a[aria-current="page"]').count(),
              1,
            );
            const dimensions = await page.evaluate(() => ({
              width: globalThis.document.documentElement.clientWidth,
              scrollWidth: globalThis.document.documentElement.scrollWidth,
              primary: globalThis
                .getComputedStyle(globalThis.document.documentElement)
                .getPropertyValue('--accent')
                .trim(),
            }));
            assert.ok(dimensions.scrollWidth <= dimensions.width + 1);
            assert.equal(
              dimensions.primary.toLowerCase(),
              fixture.brand.primary.toLowerCase(),
            );
            await page.keyboard.press('Tab');
            assert.equal(
              await page.evaluate(
                () => globalThis.document.activeElement?.textContent,
              ),
              'Skip to content',
            );
            const destination = fixture.website.pages.find(
              (item) => item.id !== definition.id,
            );
            await page
              .locator('nav')
              .getByRole('link', { name: destination.title, exact: true })
              .click();
            assert.equal(new URL(page.url()).pathname, destination.slug);
            assert.equal(
              await page.locator('main h1').textContent(),
              destination.title,
            );
            inspected++;
          }
        }
      }
    }
    assert.equal(inspected, 24);
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    await context.close();
  } finally {
    await browser?.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    rmSync(output, { recursive: true, force: true });
  }
});

test('sandboxed generated website supports real same-document navigation', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 900 },
    });
    const requests = [];
    page.on('request', (request) => requests.push(request.url()));
    for (const fixture of fixtures) {
      for (const pack of packs) {
        await page.setContent(
          '<iframe title="Institution website" sandbox=""></iframe>',
        );
        const frame = page.locator('iframe');
        await frame.evaluate(
          (element, html) => {
            element.srcdoc = html;
          },
          renderEmbeddedSite({ ...fixture, pack }),
        );
        const content = page.frameLocator('iframe');
        const home = fixture.website.pages.find(
          (item) => item.id === fixture.website.home,
        );
        const other = fixture.website.pages.find(
          (item) => item.id !== fixture.website.home,
        );
        await content
          .getByRole('heading', { name: home.title, level: 1, exact: true })
          .waitFor();
        await content
          .locator('nav')
          .getByRole('link', { name: other.title, exact: true })
          .click();
        await content
          .getByRole('heading', { name: other.title, level: 1, exact: true })
          .waitFor();
        assert.equal(
          await content.getByRole('heading', { level: 1 }).count(),
          1,
        );
        await content
          .locator('nav')
          .getByRole('link', { name: home.title, exact: true })
          .click();
        await content
          .getByRole('heading', { name: home.title, level: 1, exact: true })
          .waitFor();
      }
    }
    assert.deepEqual(
      requests.filter((url) => /^https?:/.test(url)),
      [],
    );
  } finally {
    await browser.close();
  }
});

test('composition renderer site navigates in a sandboxed frame at every width', async () => {
  // Synthetic institution built from the pinned bundle's demo fixture content,
  // restricted to pages without unbound operational components.
  const source = JSON.parse(
    readFileSync(join(bundleRoot, 'fixtures/canonical/shcu-demo.json'), 'utf8'),
  );
  const keep = new Set([
    'home',
    'learn',
    'class-one',
    'people',
    'story',
    'contact',
  ]);
  const website = {
    format: source.format,
    id: 'browser-institution',
    version: '1.0.0',
    name: 'Browser Learning Commons',
    notice: 'Offerings are confirmed each term.',
    items: source.items,
    pages: source.pages
      .filter((page) => keep.has(page.id))
      .map(({ id, intent, title, items, description }) => ({
        id,
        intent,
        title,
        ...(items ? { items } : {}),
        ...(description ? { description } : {}),
      })),
    nav: [...keep].map((id) => ({ id })),
  };
  const brand = {
    format: 'website-templates-brand/v1',
    id: 'browser-brand',
    version: '1.0.0',
    typography: 'editorial-serif',
    colors: { ink: '#1b1f3b', canvas: '#fbfaf7', accent: '#8a3b12' },
  };
  const browser = await chromium.launch({
    headless: true,
    ...(process.env['BECOMUNA_CHROMIUM_EXECUTABLE']
      ? { executablePath: process.env['BECOMUNA_CHROMIUM_EXECUTABLE'] }
      : {}),
  });
  try {
    const page = await browser.newPage();
    const requests = [];
    const errors = [];
    page.on('request', (request) => requests.push(request.url()));
    page.on('pageerror', (error) => errors.push(error.message));
    let inspected = 0;
    for (const packId of listReleasePacks()) {
      const { html } = renderSiteSnapshot({
        templateContract: buildInstalledSiteContract(packId),
        brandTokens: brand,
        content: { website },
      });
      for (const width of [320, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.setContent(
          '<iframe title="Institution website" sandbox="" style="width:100%;height:860px;border:0"></iframe>',
        );
        await page.locator('iframe').evaluate((element, value) => {
          element.srcdoc = value;
        }, html);
        const content = page.frameLocator('iframe');
        const frame = () => page.frames()[1];
        const visibleMains = () =>
          frame().evaluate(
            () =>
              [...globalThis.document.querySelectorAll('main')].filter(
                (main) => main.getClientRects().length,
              ).length,
          );
        await content.locator('article[data-home] main').waitFor();
        assert.equal(await visibleMains(), 1);
        const target = website.pages.find((item) => item.id === 'people');
        await content
          .locator('article[data-home] nav[aria-label="Primary"]')
          .getByRole('link', { name: target.title, exact: true })
          .click();
        await content.locator('#site-page-people main').waitFor();
        assert.equal(await visibleMains(), 1);
        const metrics = await frame().evaluate(() => ({
          hash: globalThis.location.hash,
          width: globalThis.document.documentElement.clientWidth,
          scrollWidth: globalThis.document.documentElement.scrollWidth,
          current: globalThis.document.querySelector(
            '#site-page-people nav[aria-label="Primary"] a[aria-current="page"]',
          )?.textContent,
        }));
        assert.equal(metrics.hash, '#site-page-people');
        assert.equal(metrics.current, target.title);
        assert.ok(
          metrics.scrollWidth <= metrics.width + 1,
          packId + '@' + width + ' overflows',
        );
        await content
          .locator('#site-page-people nav[aria-label="Primary"]')
          .getByRole('link', { name: website.pages[0].title, exact: true })
          .click();
        await content.locator('#site-page-home main').waitFor();
        inspected++;
      }
    }
    assert.equal(inspected, listReleasePacks().length * 3);
    assert.deepEqual(errors, []);
    assert.deepEqual(
      requests.filter((url) => /^https?:/.test(url)),
      [],
    );
  } finally {
    await browser.close();
  }
});

test('host pages open in the visitor page frame and send a form without scripts', async () => {
  const base = '/public/websites/harbor--main';
  const website = {
    format: 'website-templates-website/v1',
    id: 'harbor',
    version: '1.0.0',
    name: 'Harbor School',
    notice: 'Classes are confirmed each term.',
    items: [{ id: 'welcome', kind: 'article', title: 'Welcome aboard' }],
    pages: [
      { id: 'home', intent: 'home', title: 'Welcome', items: ['welcome'] },
      { id: 'team', intent: 'editorial', title: 'Our team' },
      { id: 'ask', intent: 'form', title: 'Ask us' },
    ],
    nav: [{ id: 'home', children: [{ id: 'team' }] }, { id: 'ask' }],
  };
  const definition = bindHostSnapshot({
    templateContract: buildInstalledSiteContract('community'),
    brandTokens: {
      format: 'website-templates-brand/v1',
      id: 'harbor',
      version: '1.0.0',
      typography: 'humanist-sans',
      colors: { ink: '#1b2a33', canvas: '#ffffff', accent: '#0b5c7a' },
    },
    content: { website },
  });
  const picture = `${base}/media/00000000-0000-4000-8000-000000000001/${'a'.repeat(64)}`;
  const sent = [];
  const server = createServer((request, response) => {
    // The headers the API sends with these pages.
    const html = (body) =>
      response
        .writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'x-frame-options': 'SAMEORIGIN',
          'content-security-policy':
            "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'self'",
        })
        .end(body);
    if (request.method === 'POST' && request.url === base + '/inquiries') {
      let body = '';
      request.on('data', (chunk) => (body += chunk));
      request.on('end', () => {
        sent.push(Object.fromEntries(new URLSearchParams(body)));
        html('<!DOCTYPE html><h1>Your message was sent</h1>');
      });
      return;
    }
    if (request.url === picture) {
      // The headers the API sends with a published picture.
      response
        .writeHead(200, {
          'content-type': 'image/png',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          'x-frame-options': 'DENY',
          'referrer-policy': 'no-referrer',
          'content-security-policy': "default-src 'none'; sandbox",
        })
        .end(
          Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
            'base64',
          ),
        );
      return;
    }
    const pageId = request.url.startsWith(base + '/pages/')
      ? request.url.slice((base + '/pages/').length)
      : undefined;
    if (!pageId) {
      response
        .writeHead(200, { 'content-type': 'text/html' })
        .end(
          `<iframe style="width:100%;height:95vh" sandbox="allow-forms allow-top-navigation-by-user-activation" src="${base}/pages/home"></iframe>`,
        );
      return;
    }
    html(
      renderHostPage({
        ...definition,
        visibility: 'published',
        publicationId: 'publication-1',
        pageId,
        pageBase: base + '/pages',
        hostOrigin: 'https://app.example.test',
        ...(pageId === 'ask'
          ? {
              hostBindings: {
                inquiries: [
                  {
                    pageId,
                    action: base + '/inquiries',
                    submissionToken: 'a'.repeat(43),
                    consentText: 'We use this to reply.',
                  },
                ],
              },
            }
          : pageId === 'home'
            ? {
                hostBindings: {
                  media: [
                    {
                      page: 'home',
                      role: 'hero',
                      src: picture,
                      width: 1,
                      height: 1,
                      alt: '',
                    },
                  ],
                },
              }
            : {}),
      }).html,
    );
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({
    headless: true,
    ...(process.env['BECOMUNA_CHROMIUM_EXECUTABLE']
      ? { executablePath: process.env['BECOMUNA_CHROMIUM_EXECUTABLE'] }
      : {}),
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    const site = page.frameLocator('iframe');
    const image = site.locator(`img[src="${picture}"]`);
    await image.waitFor({ state: 'attached' });
    assert.equal(
      await image.evaluate((element) =>
        element.decode().then(() => element.naturalWidth),
      ),
      1,
    );
    const header = site.locator('[data-region="masthead"]');
    const team = header.getByRole('link', { name: 'Our team' });
    assert.equal(await team.isVisible(), false);
    await header.getByRole('link', { name: 'Welcome', exact: true }).hover();
    await team.click();
    await site.getByRole('heading', { name: 'Our team', level: 1 }).waitFor();
    await header.getByRole('link', { name: 'Ask us' }).click();
    await site.getByLabel('Name').fill('Ana');
    await site.getByLabel('Email').fill('ana@example.org');
    await site.getByLabel('Message').fill('Hello');
    await site.getByRole('button', { name: 'Send inquiry' }).click();
    await site
      .getByRole('heading', { name: 'Your message was sent' })
      .waitFor();
    assert.deepEqual(sent, [
      {
        submissionToken: 'a'.repeat(43),
        name: 'Ana',
        email: 'ana@example.org',
        message: 'Hello',
      },
    ]);
  } finally {
    await browser.close();
    server.close();
  }
});
