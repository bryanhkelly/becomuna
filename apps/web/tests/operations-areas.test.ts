import assert from 'node:assert/strict';
import test from 'node:test';
import { hasWorkspaceExperience } from '@becomuna/sdk';
import { operationsAreas } from '../src/lib/operations-areas.js';
import type { NavigationContext } from '../src/navigation-model.js';

function context(capabilities: string[]): NavigationContext {
  return {
    organizationId: 'org-1',
    operationId: 'op-1',
    personal: true,
    roles: ['site_leader'],
    capabilities,
    can: (capability) => capabilities.includes(capability),
    canAny: (pattern) => capabilities.some((item) => pattern.test(item)),
    experience: (kind) =>
      hasWorkspaceExperience({ roles: ['site_leader'], capabilities }, kind),
    calendar: true,
  };
}

const titles = (capabilities: string[], needle?: string) =>
  operationsAreas(context(capabilities), needle).map((area) => [
    area.title,
    area.links.map((link) => link.title),
  ]);

void test('Site settings groups the jobs a site leader may open', () => {
  assert.deepEqual(titles(['manage_organization', 'read_finance']), [
    ['Students', ['Learning hours']],
    [
      'Communications',
      ['Announcements', 'Urgent alerts', 'Campaigns', 'Surveys'],
    ],
    ['Money', ['Finance', 'Funding', 'Marketplace']],
    [
      'Organization',
      [
        'Organization overview',
        'Partners and networks',
        'Organization settings',
      ],
    ],
  ]);
  assert.deepEqual(titles(['write_enrollment'])[0], [
    'Students',
    ['Enrollment', 'Field trips'],
  ]);
  assert.deepEqual(titles(['read_academic_record'])[0], [
    'Students',
    ['Student records', 'School year', 'Official attendance', 'Field trips'],
  ]);
});

void test('finding a task keeps only the jobs that match', () => {
  assert.deepEqual(titles(['manage_organization'], 'grants'), [
    ['Money', ['Funding']],
  ]);
  assert.deepEqual(titles(['manage_organization'], 'zzz'), []);
});
