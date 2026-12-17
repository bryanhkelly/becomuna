import test from 'node:test';
import assert from 'node:assert/strict';
import {
  initializeNavigation,
  navigationScript,
} from '../bundle/reference/navigation.mjs';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { renderPage } from '../bundle/reference/render.mjs';
import { responsiveCss } from '../bundle/reference/responsive.mjs';
import { presentationCss } from '../bundle/reference/presentation.mjs';

test('mobile menu opens, dismisses with Escape and responds to viewport changes', () => {
  const listeners = {},
    attrs = {};
  const doc = {
    activeElement: null,
    addEventListener: (name, fn) => (listeners[name] = fn),
  };
  const link = {
    focus: () => {
      doc.activeElement = link;
    },
  };
  const toggle = {
    hidden: true,
    focus: () => {
      doc.activeElement = toggle;
    },
    setAttribute: (k, v) => (attrs[k] = v),
    addEventListener: (name, fn) => (listeners[name] = fn),
  };
  const nav = {
    hidden: false,
    contains: (e) => e === link,
    querySelector: () => link,
  };
  const media = {
    matches: true,
    addEventListener: (name, fn) => (listeners[name] = fn),
  };
  doc.querySelector = (sel) => (sel === '[data-wt-nav-toggle]' ? toggle : nav);
  doc.defaultView = { matchMedia: () => media };
  initializeNavigation(doc);
  assert.equal(nav.hidden, true);
  assert.equal(toggle.hidden, false);
  assert.equal(attrs['aria-expanded'], 'false');
  listeners.click();
  assert.equal(nav.hidden, false);
  link.focus();
  listeners.keydown({ key: 'Escape', target: link, preventDefault() {} });
  assert.equal(nav.hidden, true);
  assert.equal(doc.activeElement, toggle);
  media.matches = false;
  listeners.change();
  assert.equal(nav.hidden, false);
  assert.equal(toggle.hidden, true);
  assert.equal(doc.activeElement, link);
  media.matches = true;
  listeners.change();
  assert.equal(doc.activeElement, toggle);
  assert.equal(nav.hidden, true);
  assert.doesNotThrow(() => new Function(navigationScript()));
});
test('all product home pages include one progressively enhanced primary navigation', () => {
  const registry = loadReferenceRegistry(),
    brand = registry.getBrand('community');
  for (const pack of registry.listPacks().filter((p) => !p.acceptanceOnly))
    for (const website of registry.listWebsites()) {
      const page = website.pages.find((p) => p.intent === 'home');
      const html = renderPage({
        pack,
        brand,
        website,
        pageId: page.id,
        registry,
        linkMode: 'static',
      }).html;
      assert.equal(
        (html.match(/<nav[^>]*id="wt-primary-nav"/g) ?? []).length,
        1,
      );
      assert.match(
        html,
        /aria-controls="wt-primary-nav" aria-expanded="true" hidden/,
      );
      assert.doesNotMatch(html, /<nav[^>]*id="wt-primary-nav"[^>]* hidden/);
    }
});
test('responsive semantics retain functional columns and bounded heading variants', () => {
  const css = responsiveCss(),
    presentation = presentationCss();
  assert.ok(css.includes('.wt-hero__grid:has(> :only-child)'));
  assert.ok(!css.includes('.wt-hero__grid:not(:has(.wt-media))'));
  assert.ok(
    css.includes(
      '.wt-hero__workspace:not(:has(.wt-media)){grid-template-columns:minmax(0,160px) minmax(0,1fr)}',
    ),
  );
  assert.ok(presentation.includes('--wt-hero-max:4rem'));
  assert.ok(presentation.includes('--wt-hero-max:2.25rem'));
  assert.doesNotMatch(css, /\.wt-pack-/);
});
