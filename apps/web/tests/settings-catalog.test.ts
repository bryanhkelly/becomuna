import assert from 'node:assert/strict';
import test from 'node:test';
import { classConnections } from '../src/lib/class-connections.js';
import {
  organizationSettingsGroups,
  personalSettingsGroups,
  settingsNavigation,
  siteSettingsGroups,
  type SettingsContext,
} from '../src/lib/settings-catalog.js';

function context(
  capabilities: string[],
  extras: Partial<SettingsContext['workspace']> & { personal?: boolean } = {},
): SettingsContext {
  const { personal = true, ...workspace } = extras;
  return {
    personal,
    workspace: {
      organizationId: 'org-1',
      siteId: null,
      siteScoped: false,
      roles: [],
      capabilities,
      ...workspace,
    },
  };
}

void test('personal settings stay on the account and link only existing records', () => {
  const groups = personalSettingsGroups(context([]));
  const hrefs = groups.flatMap((group) =>
    group.destinations.map((item) => item.href),
  );
  assert.deepEqual(hrefs, [
    '/me/professional-profile',
    '/notifications',
    '/me/role-invitation',
  ]);
  assert.equal(
    personalSettingsGroups(context([], { personal: false })).length,
    0,
  );
});

void test('settings navigation follows personal context and organization authority', () => {
  assert.deepEqual(
    settingsNavigation(context([])).map((item) => item.href),
    ['/me/settings'],
  );
  assert.deepEqual(
    settingsNavigation(
      context(['manage_organization'], { personal: false, siteId: 'site-1' }),
    ).map((item) => item.href),
    [
      '/organizations/org-1/settings',
      '/organizations/org-1/sites/site-1/settings',
    ],
  );
  assert.deepEqual(
    settingsNavigation(context([], { organizationId: null, personal: false })),
    [],
  );
});

void test('organization settings expose existing workspaces for the selected organization', () => {
  const manager = organizationSettingsGroups(
    context([
      'manage_organization',
      'read_finance',
      'write_finance',
      'write_enrollment',
      'write_catalog',
      'read_academic_record',
      'read_attendance',
      'read_safeguarding',
    ]),
    'org-1',
  );
  const hrefs = manager.flatMap((group) =>
    group.destinations.map((item) => item.href),
  );
  for (const href of [
    '/organizations/org-1/people',
    '/organizations/org-1/surveys',
    '/organizations/org-1/billing',
    '/organizations/org-1/purchasing',
    '/organizations/org-1/funding',
    '/catalog',
    '/completion',
    '/registrar',
    '/attendance',
    '/student-services',
    '/website-templates',
    '/me/settings',
  ]) {
    assert.ok(hrefs.includes(href), href);
  }
  const learner = organizationSettingsGroups(
    context(['read_learner']),
    'org-1',
  );
  const learnerHrefs = learner.flatMap((group) =>
    group.destinations.map((item) => item.href),
  );
  assert.ok(learnerHrefs.includes('/organizations/org-1/relationships'));
  assert.equal(
    learnerHrefs.some((href) => href.includes('/billing')),
    false,
  );
  assert.equal(learnerHrefs.includes('/completion'), false);
  const otherOrganization = organizationSettingsGroups(
    context(['manage_organization']),
    'org-2',
  );
  assert.deepEqual(
    otherOrganization.flatMap((group) =>
      group.destinations.map((item) => item.href),
    ),
    ['/me/settings'],
  );
});

void test('site settings keep website and launch labels and hide organization commands from delegated leaders', () => {
  const delegated = siteSettingsGroups({
    context: context(['manage_organization'], {
      siteId: 'site-1',
      siteScoped: true,
    }),
    organizationId: 'org-1',
    siteId: 'site-1',
    operationId: 'operation-1',
    canManageSite: true,
    canManageOrganization: false,
  });
  const labels = delegated.flatMap((group) =>
    group.destinations.map((item) => item.label),
  );
  assert.ok(labels.includes('Manage website and brand'));
  assert.ok(labels.includes('Open Launch Studio'));
  assert.equal(labels.includes('Manage staff and permissions'), false);
  assert.equal(
    siteSettingsGroups({
      context: context(['manage_organization']),
      organizationId: 'org-1',
      siteId: 'site-1',
      operationId: undefined,
      canManageSite: false,
      canManageOrganization: false,
    }).length,
    0,
  );
});

void test('class pages connect to the existing learner, teaching and record routes', () => {
  const learner = classConnections('learner', 'class-1', {
    roles: ['learner'],
    capabilities: ['read_learner'],
  });
  assert.ok(
    learner.some((item) => item.href === '/learning/classroom-connect'),
  );
  assert.equal(
    learner.some((item) => item.href === '/learning/classes/class-1'),
    false,
  );
  const teacher = classConnections('teaching', 'class-1', {
    roles: ['teacher'],
    capabilities: ['read_learner'],
  });
  assert.ok(teacher.some((item) => item.href === '/facilitation'));
  assert.ok(teacher.some((item) => item.href === '/learning/classes/class-1'));
  assert.equal(
    teacher.some((item) => item.href === '/teaching/classes/class-1'),
    false,
  );
  const registrar = classConnections('record', 'class-1', {
    roles: ['registrar'],
    capabilities: ['write_enrollment'],
  });
  assert.deepEqual(
    registrar.map((item) => item.href),
    ['/enrollments'],
  );
});
