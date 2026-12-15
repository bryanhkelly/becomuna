import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import { chromium } from 'playwright';
import { renderEmbeddedSite } from './renderer.mjs';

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
