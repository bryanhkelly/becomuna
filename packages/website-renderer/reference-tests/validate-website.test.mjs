import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWebsiteSpec } from '../bundle/reference/validate-website.mjs';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';

test('canonical websites pass structural validation', () => {
  const reg = loadReferenceRegistry();
  for (const website of reg.listWebsites()) {
    const v = validateWebsiteSpec(website);
    assert.equal(v.status, 'passed', website.id + ': ' + v.errors.join(', '));
  }
});

test('broken references fail validation', () => {
  const v = validateWebsiteSpec({
    id: 'x',
    items: [{ id: 'a', kind: 'class', title: 'A' }],
    pages: [{ id: 'p', intent: 'home', title: 'H', items: ['missing'] }],
    nav: [{ id: 'p' }],
  });
  assert.equal(v.status, 'failed');
});
test('malformed authored input returns bounded errors rather than crashing', () => {
  const registry = loadReferenceRegistry(),
    valid = registry.getWebsite('shcu-demo');
  for (const candidate of [
    null,
    { ...valid, items: {} },
    { ...valid, pages: [null] },
    { ...valid, nav: [{ id: 'home', children: 'invalid' }] },
    { ...valid, items: [{ id: 'x', kind: 'class', title: 'x', body: 42 }] },
    {
      ...valid,
      pages: [{ id: 'home', intent: 'home', title: 'x', items: ['missing'] }],
    },
    { ...valid, notice: 'x'.repeat(8193) },
  ]) {
    assert.equal(validateWebsiteSpec(candidate).status, 'failed');
  }
  const cyclic = { ...valid };
  cyclic.nav = [{ id: 'home', children: cyclic }];
  assert.equal(validateWebsiteSpec(cyclic).status, 'failed');
  const access = { ...valid };
  Object.defineProperty(access, 'notice', {
    enumerable: true,
    get() {
      throw Error('must not run');
    },
  });
  assert.equal(validateWebsiteSpec(access).status, 'failed');
});
