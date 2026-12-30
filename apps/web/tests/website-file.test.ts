import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  beyondStudio,
  parseBrandFile,
  parseWebsiteFile,
} from '../src/lib/website-file.js';
import {
  compileStudioWebsite,
  designPackKind,
  initialStudioDraft,
} from '../src/lib/website-studio.js';

const website = {
  format: 'website-templates-website/v1',
  id: 'harbor',
  name: ' Harbor Learning ',
  notice: 'Draft.',
  items: [],
  pages: [{ id: 'home' }, { id: 'visit' }],
  nav: [{ id: 'visit' }],
};

void test('a website file keeps its exact content', () => {
  const parsed = parseWebsiteFile(JSON.stringify(website));
  assert.equal(parsed.name, 'Harbor Learning');
  assert.equal(parsed.pageCount, 2);
  assert.equal(parsed.notice, 'Draft.');
  assert.deepEqual(parsed.content, { website });
});

void test('another kind of file is refused with the reason', () => {
  assert.throws(() => parseWebsiteFile('<html>'), /not valid JSON/);
  assert.throws(() => parseWebsiteFile('[]'), /website file/);
  assert.throws(
    () => parseWebsiteFile('{"format":"website-templates-brand/v1"}'),
    /website-templates-website\/v1/,
  );
  assert.throws(
    () => parseWebsiteFile(JSON.stringify({ ...website, name: ' ' })),
    /no name/,
  );
  assert.throws(
    () => parseWebsiteFile(JSON.stringify({ ...website, pages: [] })),
    /no pages/,
  );
  assert.throws(() => parseBrandFile(JSON.stringify(website)), /brand file/);
});

void test('only a website the studio cannot hold is kept from it', () => {
  const templateContract = { kind: designPackKind };
  const studio = compileStudioWebsite(
    { ...initialStudioDraft('Harbor', 'atlas'), about: 'a', contact: 'c' },
    'one',
  );
  assert.equal(beyondStudio({ content: studio, templateContract }), false);
  assert.equal(beyondStudio({ content: { website }, templateContract }), true);
  const levels = structuredClone(studio) as {
    website: { nav: { id: string; children?: { id: string }[] }[] };
  };
  levels.website.nav[0]!.children = [{ id: 'about' }];
  assert.equal(beyondStudio({ content: levels, templateContract }), true);
  assert.equal(
    beyondStudio({ content: { identity: 'Harbor' }, templateContract: {} }),
    false,
  );
});
