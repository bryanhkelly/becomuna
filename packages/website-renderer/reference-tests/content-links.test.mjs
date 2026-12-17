import test from 'node:test';
import assert from 'node:assert/strict';
import {
  topicDestinations,
  relatedDestinations,
  contentFacts,
  destinationList,
} from '../bundle/reference/content-links.mjs';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { renderPage } from '../bundle/reference/render.mjs';
import { createPageLinker } from '../bundle/reference/links.mjs';

const website = {
  id: 'authored-site',
  name: 'Community & learning',
  items: [
    {
      id: 'course-one',
      kind: 'class',
      title: 'Digital <skills>',
      summary: 'A supplied class description.',
      durationMinutes: 75,
    },
    {
      id: 'story-one',
      kind: 'article',
      title: 'A story',
      summary: 'An authored story.',
    },
  ],
  pages: [
    {
      id: 'home',
      intent: 'home',
      title: 'Welcome',
      description: 'Authored & useful introduction',
      items: ['course-one', 'story-one'],
    },
    {
      id: 'learning',
      intent: 'collection',
      title: 'Learning',
      items: ['course-one'],
    },
    {
      id: 'course',
      intent: 'detail',
      title: 'Digital skills',
      items: ['course-one'],
    },
    {
      id: 'story',
      intent: 'editorial',
      title: 'A story',
      items: ['story-one'],
    },
    {
      id: 'contact',
      intent: 'contact',
      title: 'Contact',
      description: 'Contact the office for details.',
      items: [],
    },
  ],
  nav: [{ id: 'home' }, { id: 'learning' }, { id: 'story' }, { id: 'contact' }],
};
const ctx = {
  website,
  page: website.pages[0],
  pageHref: createPageLinker({ website, mode: 'static' }),
};
test('topic and related destinations use existing page records without duplicating links', () => {
  assert.deepEqual(
    topicDestinations(ctx).map((x) => x.href),
    ['learning.html', 'story.html'],
  );
  assert.deepEqual(
    relatedDestinations(ctx).map((x) => x.href),
    ['course.html', 'story.html'],
  );
  assert.match(
    destinationList(relatedDestinations(ctx)),
    /Digital &lt;skills&gt;/,
  );
  assert.deepEqual(contentFacts(ctx), [
    ['Learning options', '1'],
    ['Featured session', '75 min'],
    ['Next step', 'Contact'],
  ]);
});
test('missing content cannot create fake links or claims', () => {
  const empty = {
    website: { pages: [{ id: 'home' }], items: [] },
    page: { id: 'home' },
    pageHref: () => null,
  };
  assert.deepEqual(topicDestinations(empty), []);
  assert.deepEqual(relatedDestinations(empty), []);
  assert.deepEqual(contentFacts(empty), []);
  assert.equal(destinationList([]), '');
});
test('every template uses authored descriptions and does not invent contacts', () => {
  const registry = loadReferenceRegistry(),
    brand = registry.listBrands()[0];
  for (const pack of registry.listPacks().filter((p) => !p.acceptanceOnly)) {
    const home = renderPage({
      pack,
      brand,
      website,
      pageId: 'home',
      registry,
      linkMode: 'static',
    }).html;
    assert.match(home, /Authored &amp; useful introduction/, pack.id);
    assert.doesNotMatch(
      home,
      /Institutional pillar copy|Practice-ready|Discovery-first demonstration layout/,
      pack.id,
    );
    const contact = renderPage({
      pack,
      brand,
      website,
      pageId: 'contact',
      registry,
      linkMode: 'static',
    }).html;
    assert.match(contact, /Contact the office for details\./, pack.id);
    assert.doesNotMatch(
      contact,
      /example@example\.invalid|Map placeholder/,
      pack.id,
    );
  }
});
