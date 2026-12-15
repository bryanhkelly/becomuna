import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildVersionedBrand,
  buildVersionedWebsite,
  compileWebsiteRevisionFromBrief,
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
