import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProductNavigationGroup } from '@becomuna/brentwood';
import {
  buildWorkspaceNavigation,
  markCurrentDestination,
} from '../src/workspace-navigation.js';
import { destinationDefinitions } from '../src/navigation-model.js';
import { searchNavigation } from '../src/components/navigation-search.js';
import { workspaceRecordAction } from '../src/lib/workspace-actions.js';
import type { SessionData } from '../src/lib/session.js';

const organizationId = '11111111-1111-4111-8111-111111111111';

function administrator(): SessionData {
  return {
    actor: { personId: 'actor', givenName: 'Avery', familyName: 'Admin' },
    context: { grantKind: 'self', representedPersonId: 'actor' },
    workspace: {
      state: 'resolved',
      organizationId,
      operationId: null,
      roles: ['organization_administrator'],
      capabilities: [
        'manage_organization',
        'write_catalog',
        'write_enrollment',
        'write_finance',
      ],
    },
  } as unknown as SessionData;
}

function current(groups: readonly ProductNavigationGroup[]) {
  return groups
    .flatMap((group) => group.items)
    .filter((item) => item.current)
    .map((item) => item.id);
}

void test('detail pages highlight exactly one destination', () => {
  const session = administrator();
  assert.deepEqual(current(buildWorkspaceNavigation(session, '/classes/abc')), [
    'classes',
  ]);
  assert.deepEqual(
    current(
      buildWorkspaceNavigation(
        session,
        `/organizations/${organizationId}/funding`,
      ),
    ),
    ['funding'],
  );
  assert.deepEqual(
    current(
      buildWorkspaceNavigation(
        session,
        `/organizations/${organizationId}/people`,
      ),
    ),
    ['organization-people'],
  );
  assert.deepEqual(
    buildWorkspaceNavigation(session, '/').map((group) => [
      group.label ?? '',
      group.items.length > 8 ? 'many' : group.items.map((item) => item.label),
    ]),
    [
      [
        '',
        [
          'Home',
          'People',
          'Programs',
          'Operations',
          'Calendar',
          'Messages',
          'Curriculum',
          'Marketplace',
        ],
      ],
      ['Unassigned links', 'many'],
    ],
  );
  assert.deepEqual(current(buildWorkspaceNavigation(session, '/')), ['home']);
  assert.deepEqual(
    current(buildWorkspaceNavigation(session, '/me/settings/activity')),
    ['settings-activity'],
  );
  assert.deepEqual(
    current(buildWorkspaceNavigation(session, '/deployments/abc/credentials')),
    ['deployments'],
  );
});

void test('registered detail paths stay current when no destination prefix matches', () => {
  // As in the registry, a hint flag is computed from the path being viewed.
  const groups = (pathname: string): ProductNavigationGroup[] => [
    {
      id: 'instructional',
      items: [
        { id: 'teaching', label: 'Teaching', icon: null, href: '/teaching' },
        {
          id: 'facilitation',
          label: 'Sessions',
          icon: null,
          href: '/facilitation',
          current: pathname.startsWith('/sessions/'),
        },
      ],
    },
  ];
  assert.deepEqual(
    current(markCurrentDestination(groups('/sessions/x'), '/sessions/x')),
    ['facilitation'],
  );
  assert.deepEqual(
    current(markCurrentDestination(groups('/me/settings'), '/me/settings')),
    [],
  );
});

void test('navigation search returns only registered destinations', () => {
  const groups = buildWorkspaceNavigation(administrator(), '/');
  const all = searchNavigation(groups, '').flatMap((group) => group.items);
  const registered = groups.flatMap((group) => group.items);
  assert.equal(all.length, registered.length);
  const enrollment = searchNavigation(groups, 'admissions');
  assert.deepEqual(
    enrollment.flatMap((group) => group.items.map((item) => item.id)),
    ['/enrollments'],
  );
  assert.deepEqual(
    searchNavigation(groups, 'unassigned classes').flatMap((group) =>
      group.items.map((item) => item.label),
    ),
    ['Classes', 'Teaching Classes'],
  );
  assert.deepEqual(
    searchNavigation(groups, 'gradebook').map((group) => group.label),
    ['Unassigned links'],
  );
});

void test('an organization administrator sees every screen, once', () => {
  const ids = (session: SessionData) =>
    buildWorkspaceNavigation(session, '/').flatMap((group) =>
      group.items.map((item) => item.id),
    );
  assert.deepEqual(
    ids(administrator()).sort(),
    destinationDefinitions.map((destination) => destination.id).sort(),
  );
  // Everyone else sees only what their own roles open.
  const base = administrator();
  const learnerIds = ids({
    ...base,
    workspace: {
      ...base.workspace,
      roles: ['learner'],
      capabilities: ['read_learner'],
    },
  });
  assert.ok(learnerIds.includes('learning-attendance'));
  assert.ok(learnerIds.includes('settings-activity'));
  for (const id of ['registrar', 'organization-settings', 'family-records'])
    assert.equal(learnerIds.includes(id), false, id);
});

void test('every Home record kind has a direct action', () => {
  const classId = '22222222-2222-4222-8222-222222222222';
  assert.deepEqual(workspaceRecordAction('teaching_classes', { classId }, []), {
    href: `/teaching/classes/${classId}`,
    label: 'Manage class',
  });
  assert.deepEqual(workspaceRecordAction('learning_classes', { classId }, []), {
    href: `/learning/classes/${classId}`,
    label: 'Continue learning',
  });
  const admission = { personId: 'p', deploymentId: 'd' };
  assert.deepEqual(
    workspaceRecordAction('admissions', admission, ['write_enrollment']),
    {
      href: '/enrollments?deploymentId=d&personId=p',
      label: 'Review application',
    },
  );
  assert.deepEqual(workspaceRecordAction('admissions', admission, []), {
    href: '/discover/d?personId=p',
    label: 'View application',
  });
  for (const kind of [
    'conferences',
    'dependents',
    'academic_records',
    'facilitation',
  ])
    assert.ok(workspaceRecordAction(kind, {}, []), kind);
  assert.equal(workspaceRecordAction('unknown', {}, []), null);
});
