import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProductNavigationGroup } from '@becomuna/brentwood';
import {
  buildWorkspaceNavigation,
  markCurrentDestination,
} from '../src/workspace-navigation.js';
import {
  destinationDefinitions,
  menuDestinations,
  navigationContext,
} from '../src/navigation-model.js';
import { matchPath, recordGroups } from '../src/lib/record-matches.js';
import { searchNavigation } from '../src/lib/navigation-matches.js';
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
  // Classes are reached from Programs, so no menu item is theirs.
  assert.deepEqual(
    current(buildWorkspaceNavigation(session, '/classes/abc')),
    [],
  );
  assert.deepEqual(
    current(
      buildWorkspaceNavigation(
        session,
        `/organizations/${organizationId}/billing/abc`,
      ),
    ),
    ['site-settings'],
  );
  assert.deepEqual(
    current(
      buildWorkspaceNavigation(
        session,
        `/organizations/${organizationId}/people/abc`,
      ),
    ),
    ['people'],
  );
  assert.deepEqual(
    buildWorkspaceNavigation(session, '/').map((group) => [
      group.label ?? '',
      group.items.map((item) => item.label),
    ]),
    [
      [
        '',
        [
          'Home',
          'Work queue',
          'People',
          'Programs',
          'Curriculum',
          'Marketplace',
          'Site settings',
          'Calendar',
          'Messages',
        ],
      ],
      ['More', ['Discover']],
    ],
  );
  assert.deepEqual(current(buildWorkspaceNavigation(session, '/')), ['home']);
  assert.deepEqual(
    current(buildWorkspaceNavigation(session, '/me/settings/activity')),
    [],
  );
  assert.deepEqual(
    current(buildWorkspaceNavigation(session, '/deployments/abc/credentials')),
    ['program-overview'],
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

void test('search finds every page the person can open, and no other', () => {
  const session = administrator();
  const found = searchNavigation(session, '').flatMap((group) =>
    group.items.map((item) => item.label),
  );
  const context = navigationContext(session);
  const menu = menuDestinations(context);
  assert.deepEqual(
    found.sort(),
    destinationDefinitions
      .filter((item) => menu.includes(item) || item.visible(context))
      .map((item) => item.label)
      .sort(),
  );
  const labels = (query: string) =>
    searchNavigation(session, query).map((group) => [
      group.label,
      ...group.items.map((item) => item.label),
    ]);
  assert.deepEqual(labels('enrollment'), [['Other pages', 'Enrollment']]);
  // Pages outside the menu stay findable; other roles' pages do not appear.
  assert.deepEqual(labels('sign-in'), [['Other pages', 'Sign-in & security']]);
  assert.deepEqual(labels('gradebook'), []);
});

void test('found records are grouped by kind and open their own page', () => {
  const match = (
    kind: Parameters<typeof matchPath>[0]['kind'],
    organizationId: string | null = null,
  ) => ({ kind, id: 'x', organizationId, title: kind, detail: null });
  assert.deepEqual(
    recordGroups([
      match('class', 'o'),
      match('person', 'o'),
      match('contact'),
      match('child'),
      match('program', 'o'),
      match('site', 'o'),
    ]).map((group) => [group.label, ...group.items.map((item) => item.id)]),
    [
      ['My Family', '/family?learnerId=x'],
      ['People', '/organizations/o/people/x', '/people?person=x'],
      ['Classes', '/classes/x'],
      ['Programs', '/programs/x'],
      ['Sites', '/organizations/o/sites/x/settings'],
    ],
  );
  // A record that names no organization its page needs is not offered.
  assert.deepEqual(recordGroups([match('site')]), []);
});

void test('More holds only pages the person can open and the menu lacks', () => {
  const session = administrator();
  const [menu, more] = buildWorkspaceNavigation(session, '/');
  const context = navigationContext(session);
  assert.equal(more?.label, 'More');
  const menuIds = new Set(menu?.items.map((item) => item.id));
  for (const item of more?.items ?? []) {
    assert.equal(menuIds.has(item.id), false, item.id);
    const definition = destinationDefinitions.find(
      (candidate) => candidate.id === item.id,
    );
    assert.ok(definition?.visible(context), item.id);
    assert.equal(definition?.elsewhere, undefined, item.id);
  }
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
  // Each opens the record itself when the item names it.
  assert.equal(
    workspaceRecordAction('conferences', {}, [], 'booking')?.href,
    '/conferences?conference=booking',
  );
  assert.equal(
    workspaceRecordAction('dependents', { personId: 'child' }, [])?.href,
    '/family?learnerId=child',
  );
  assert.equal(
    workspaceRecordAction('academic_records', { personId: 'p' }, [
      'read_academic_record',
    ])?.href,
    '/registrar?learnerId=p',
  );
});
