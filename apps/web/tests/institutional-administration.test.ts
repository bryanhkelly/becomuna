import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const routes = readFileSync(new URL('src/workspace-routes.tsx', root), 'utf8');
const overview = readFileSync(
  new URL('src/pages/organization-page.tsx', root),
  'utf8',
);
const people = readFileSync(
  new URL('src/pages/institutional-people-page.tsx', root),
  'utf8',
);
const relationships = readFileSync(
  new URL('src/pages/institutional-relationships-page.tsx', root),
  'utf8',
);
const classification = readFileSync(
  new URL('src/pages/institutional-tags-page.tsx', root),
  'utf8',
);
const settings = readFileSync(
  new URL('src/pages/institutional-settings-page.tsx', root),
  'utf8',
);

const siteSettings = readFileSync(
  new URL('src/pages/site-settings-page.tsx', root),
  'utf8',
);

void test('institutional administration routes resolve through the shared app shell', () => {
  for (const route of [
    '/organizations/:organizationId',
    '/organizations/:organizationId/people',
    '/organizations/:organizationId/relationships',
    '/organizations/:organizationId/classification',
    '/organizations/:organizationId/settings',
    '/organizations/:organizationId/sites/:siteId/settings',
  ]) {
    assert.ok(routes.includes(`path: '${route}'`), route);
  }
});

void test('institutional administration uses the canonical supported operations', () => {
  const operationSources = [
    overview,
    people,
    relationships,
    classification,
    settings,
    siteSettings,
  ].join('\n');
  for (const operation of [
    '/api/v1/organizations/{organizationId}/operations',
    '/api/v1/organizations/{organizationId}/sites',
    '/api/v1/organizations/{organizationId}/spaces',
    '/api/v1/organizations/{organizationId}/sites/{siteId}',
    '/api/v1/organizations/{organizationId}/sites/{siteId}/transitions',
    '/api/v1/organizations/{organizationId}/sites/{siteId}/route-identity',
    '/api/v1/organizations/{organizationId}/people',
    '/api/v1/organizations/{organizationId}/role-assignments',
    '/api/v1/organizations/{organizationId}/invitations',
    '/api/v1/organizations/{organizationId}/networks',
    '/api/v1/affiliations',
    '/api/v1/organizations/{organizationId}/tags',
    '/api/v1/organizations/{organizationId}/records',
  ]) {
    assert.ok(
      operationSources.includes(operation),
      `missing generated SDK operation path ${operation}`,
    );
  }
});

void test('personal choices are not institutional policy', () => {
  assert.ok(settings.includes('/me/settings'));
  assert.doesNotMatch(
    settings + siteSettings,
    /\/api\/v1\/me\/channel-choices/,
  );
});
