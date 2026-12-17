import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildVersionedBrand,
  buildVersionedWebsite,
  compileWebsiteRevisionFromBrief,
  compileReferenceWebsiteCandidate,
  mapWebsiteBrandBriefToAuthoring,
} from '../src/modules/launch/website-authoring.js';
import type { BriefField } from '../src/modules/launch/workspace-contracts.js';

const site = '10000000-0000-4000-8000-000000000001';
const template = {
  kind: 'becomuna-website-pack/v1',
  pack: { patterns: ['home', 'collection'] },
};

function known(value: string): BriefField {
  return { state: 'known', value, basis: 'user_confirmed' };
}

void test('website compilation uses persisted brief fields, not ad hoc fixtures', () => {
  const fields: Record<string, BriefField> = {
    'institution.name': known('Community Learning Center'),
    'hero.headline': known('Learn together'),
    'hero.summary': known('Evening programs for adults.'),
    'about.summary': known('A place for learning.'),
    'audience.primary': known('Working adults'),
    'contact.callToAction': known('Contact the community office.'),
    'programs.featured': {
      state: 'known',
      value: ['Bookkeeping', 'Digital skills'],
      basis: 'user_confirmed',
    },
  };
  const authoring = mapWebsiteBrandBriefToAuthoring(fields);
  const output = buildVersionedWebsite(authoring, template, site);
  assert.equal(output.website.name, 'Community Learning Center');
  assert.ok(!JSON.stringify(output).includes('Private source'));
});

void test('compileWebsiteRevisionFromBrief enforces generation readiness', () => {
  const fields: Record<string, BriefField> = {
    'institution.name': known('Incomplete site'),
    'audience.primary': { state: 'unknown', note: 'Needs research' },
    'hero.headline': known('Headline'),
    'about.summary': known('About'),
    'contact.callToAction': known('Call'),
    'brand.primaryColor': known('#112233'),
  };
  assert.throws(() =>
    compileWebsiteRevisionFromBrief(
      'website_brand',
      fields,
      [],
      template,
      site,
    ),
  );
});

void test('versioned brand tokens require explicit readable colors', () => {
  const brand = {
    primary: '#5B286D',
    surface: '#FFFFFF',
    ink: '#202020',
    font: 'serif',
  };
  assert.deepEqual(buildVersionedBrand(brand), {
    ...brand,
    primary: '#5b286d',
    surface: '#ffffff',
  });
  assert.throws(() => buildVersionedBrand({ ...brand, primary: '#ffffff' }));
});

void test('reference candidate compiles confirmed brief data without fixture identities', () => {
  const fields: Record<string, BriefField> = {
    'institution.name': known('Community Learning Center'),
    'hero.headline': known('Learn together'),
    'hero.summary': known('Evening programs for adults.'),
    'about.summary': known('A place for learning.'),
    'audience.primary': known('Working adults'),
    'contact.callToAction': known('Contact the community office.'),
    'brand.primaryColor': known('#5b286d'),
    'programs.featured': {
      state: 'known',
      value: ['Bookkeeping', 'Digital skills'],
      basis: 'user_confirmed',
    },
  };
  // Readiness depends on the persisted brief's actual definitions.
  const brand = {
    primary: '#5b286d',
    surface: '#ffffff',
    ink: '#202020',
    font: 'serif',
  };
  const patterns = {
    home: 'home-community',
    editorial: 'editorial-longform',
    collection: 'collection-grid',
  };
  const candidate = compileReferenceWebsiteCandidate(
    'website_brand',
    fields,
    Object.keys(fields),
    patterns,
    site,
    brand,
  );
  assert.equal(candidate.website.id, 'site-' + site);
  assert.equal(candidate.website.name, 'Community Learning Center');
  assert.equal(candidate.website.pages[0]?.title, 'Learn together');
  assert.equal(candidate.brand.colors.accent, '#5b286d');
  assert.deepEqual(
    candidate.website.nav.map((node) => node.id),
    candidate.website.pages.map((page) => page.id),
  );
  assert.equal(
    candidate.website.items.find((item) => item.id === 'contact')?.summary,
    'Contact the community office.',
  );
  assert.equal(
    candidate.website.pages.some((page) => page.intent === 'form'),
    false,
  );
  const programs = candidate.website.pages.find(
    (page) => page.id === 'programs',
  );
  assert.equal(programs?.intent, 'collection');
  assert.equal(programs?.offerings, 'open-registration');
  assert.throws(() =>
    compileReferenceWebsiteCandidate(
      'website_brand',
      fields,
      Object.keys(fields),
      { home: 'home-community' },
      site,
      brand,
    ),
  );
});
