import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { hasWorkspaceExperience } from '@becomuna/sdk';
import { matchPath } from 'react-router-dom';
import {
  destinationDefinitions,
  menuDestinations,
  menuGroups,
  phoneDestinations,
  phoneMenus,
  roleMenus,
  ownsPath,
  prefixScore,
  shellOwnedRoutes,
  workspaceRoles,
  type NavigationContext,
} from '../src/navigation-model.js';

// Registered route patterns, read from the literal registry without
// evaluating page modules.
const registeredPaths = [
  ...readFileSync(
    new URL('../src/workspace-routes.tsx', import.meta.url),
    'utf8',
  ).matchAll(/\bpath:\s*'([^']+)'/g),
].map((match) => match[1] ?? '');

const everything: NavigationContext = {
  organizationId: 'x',
  operationId: 'x',
  personal: true,
  roles: [],
  capabilities: ['read_student_support'],
  can: () => true,
  canAny: () => true,
  experience: () => true,
  calendar: true,
};

function samplePath(pattern: string) {
  return pattern.replace(/:[A-Za-z]+/g, 'x').replace(/\*$/, 'x');
}

function owners(pathname: string) {
  return destinationDefinitions
    .filter(
      (destination) =>
        prefixScore(pathname, destination.href(everything)) > 0 ||
        ownsPath(destination, pathname),
    )
    .map((destination) => destination.id);
}

void test('destinations have unique ids and every menu names real destinations', () => {
  const ids = destinationDefinitions.map((destination) => destination.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const [role, menu] of Object.entries(roleMenus))
    for (const id of menu) assert.ok(ids.includes(id), `${role}: ${id}`);
});

void test('every registered route is owned by a destination or by the shell', () => {
  assert.ok(registeredPaths.length > 50);
  const unowned = registeredPaths.filter((pattern) => {
    if (pattern === '*') return false;
    const pathname = samplePath(pattern);
    const shell = shellOwnedRoutes.some((route) =>
      Boolean(matchPath(route, pathname)),
    );
    return !shell && owners(pathname).length === 0;
  });
  assert.deepEqual(unowned, []);
});

void test('shell-owned routes are not also navigation destinations', () => {
  for (const route of shellOwnedRoutes) {
    const pathname = samplePath(route);
    assert.deepEqual(owners(pathname), [], route);
  }
});

function member(roles: string[], capabilities: string[]): NavigationContext {
  const workspace = { roles, capabilities };
  return {
    ...everything,
    ...workspace,
    can: (capability) => capabilities.includes(capability),
    canAny: (pattern) => capabilities.some((item) => pattern.test(item)),
    experience: (kind) => hasWorkspaceExperience(workspace, kind),
  };
}

// The menus the product owner approved on 2026-12-27, with Messages for all.
void test('each role sees its approved menu, in the approved order', () => {
  const menus: [string, string[], string[], string[]][] = [
    [
      'learner',
      ['learner'],
      ['read_learner'],
      [
        'Home',
        'My Learning',
        'Assignments',
        'Calendar',
        'Messages',
        'Discover',
      ],
    ],
    [
      'family',
      ['guardian'],
      ['guardian_relationship'],
      ['Home', 'My Family', 'Calendar', 'Messages', 'Discover'],
    ],
    [
      // Teachers may read learners; that does not make them learners.
      'teacher',
      ['teacher'],
      ['read_gradebook', 'read_learner', 'write_conference', 'write_gradebook'],
      ['Home', 'Work queue', 'My Teaching', 'Calendar', 'Messages'],
    ],
    [
      'facilitator',
      ['room_facilitator'],
      ['facilitate_room', 'write_presence'],
      ['Home', 'My Sessions', 'People', 'Calendar', 'Messages'],
    ],
    [
      'registrar',
      ['registrar'],
      [
        'write_enrollment',
        'write_catalog',
        'write_academic_record',
        'read_student_support',
      ],
      [
        'Home',
        'Work queue',
        'Enrollment',
        'Student records',
        'People',
        'Calendar',
        'Messages',
      ],
    ],
    [
      'site-leader',
      ['site_leader'],
      ['manage_organization'],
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
    [
      'student-services',
      ['counselor'],
      ['read_student_support'],
      ['Home', 'Student services', 'Calendar', 'Messages'],
    ],
    [
      'finance',
      ['bookkeeper'],
      ['read_finance'],
      ['Home', 'Finance', 'Calendar', 'Messages'],
    ],
    [
      'executive',
      ['executive'],
      [],
      ['Home', 'Reports', 'Calendar', 'Messages'],
    ],
    [
      'platform',
      ['platform_operator'],
      ['administer_accounts', 'approve_site_launch'],
      [
        'Home',
        'Accounts',
        'Launch approvals',
        'Reports',
        'Calendar',
        'Messages',
      ],
    ],
    [
      'member',
      ['partner_administrator'],
      ['coordinate_partner'],
      ['Home', 'Calendar', 'Messages', 'Discover'],
    ],
  ];
  for (const [role, roles, capabilities, expected] of menus) {
    const context = member(roles, capabilities);
    assert.deepEqual(workspaceRoles(context), [role]);
    assert.deepEqual(
      menuDestinations(context).map((item) => item.label),
      expected,
      role,
    );
  }
});

void test('whoever leads keeps the leader’s menu with a registrar’s permissions too', () => {
  const work = [
    'read_directory',
    'read_catalog',
    'write_catalog',
    'write_enrollment',
    'read_attendance',
    'write_attendance',
    'read_academic_record',
    'issue_academic_record',
    'write_conference',
    'write_event',
    'read_gradebook',
    'write_gradebook',
    'read_submission',
    'record_completion',
    'manage_delivery',
  ];
  const labels = (role: string, capabilities: string[]) =>
    menuDestinations(member([role], capabilities)).map((item) => item.label);
  for (const [role, more] of [
    ['site_leader', work],
    ['organization_administrator', [...work, 'read_finance', 'write_finance']],
  ] as const) {
    const context = member([role], ['manage_organization', ...more]);
    assert.deepEqual(workspaceRoles(context), ['site-leader']);
    assert.deepEqual(
      labels(role, ['manage_organization', ...more]),
      labels(role, ['manage_organization']),
    );
  }
  // A leader who also holds the registrar role has both.
  assert.deepEqual(
    workspaceRoles(
      member(['site_leader', 'registrar'], ['manage_organization', ...work]),
    ),
    ['site-leader', 'registrar'],
  );
});

void test('platform staff open their own Home, whatever else they manage', () => {
  const context = member(
    ['platform_operator', 'organization_administrator'],
    ['administer_accounts', 'approve_site_launch', 'manage_organization'],
  );
  assert.deepEqual(workspaceRoles(context), ['platform', 'site-leader']);
});

void test('several roles share one menu without repeats', () => {
  const context = member(
    ['teacher', 'guardian'],
    ['read_learner', 'write_gradebook', 'guardian_relationship'],
  );
  assert.deepEqual(workspaceRoles(context), ['teacher', 'family']);
  assert.deepEqual(
    menuDestinations(context).map((item) => item.label),
    [
      'Home',
      'Work queue',
      'My Family',
      'My Teaching',
      'Calendar',
      'Messages',
      'Discover',
    ],
  );
});

void test('someone with work and family of their own sees them apart, each item once', () => {
  const groups = (roles: string[], capabilities: string[]) =>
    menuGroups(member(roles, capabilities)).map((group) => [
      group.label,
      group.items.map((item) => item.label),
    ]);
  assert.deepEqual(
    groups(
      ['teacher', 'guardian'],
      ['read_learner', 'write_gradebook', 'guardian_relationship'],
    ),
    [
      [undefined, ['Home']],
      ['Work', ['Work queue', 'My Teaching']],
      ['Family', ['My Family', 'Discover']],
      [undefined, ['Calendar', 'Messages']],
    ],
  );
  const labels = (roles: string[], capabilities: string[]) =>
    groups(roles, capabilities).map(([label]) => label);
  assert.deepEqual(
    labels(
      ['registrar', 'learner', 'guardian'],
      ['write_enrollment', 'read_learner', 'guardian_relationship'],
    ),
    [undefined, 'Work', 'Family and learning', undefined],
  );
  // One kind of role keeps one plain list, however many roles there are.
  for (const [roles, capabilities] of [
    [['guardian'], ['guardian_relationship']],
    [
      ['guardian', 'learner'],
      ['guardian_relationship', 'read_learner'],
    ],
    [
      ['site_leader', 'registrar'],
      ['manage_organization', 'write_enrollment'],
    ],
  ] as const)
    assert.deepEqual(labels([...roles], [...capabilities]), [undefined]);
});

void test('everyone can open their own Work queue, from the menus approved for it', () => {
  const work = destinationDefinitions.find((item) => item.id === 'work');
  for (const [roles, capabilities, inMenu] of [
    [['teacher'], ['write_gradebook'], true],
    [['registrar'], ['write_enrollment'], true],
    [['guardian'], ['guardian_relationship'], false],
    [['learner'], ['read_learner'], false],
  ] as const) {
    const context = member([...roles], [...capabilities]);
    assert.equal(work?.visible(context), true, roles[0]);
    assert.equal(
      menuDestinations(context).some((item) => item.id === 'work'),
      inMenu,
      roles[0],
    );
    // Someone acting for another person does not carry their own queue.
    assert.equal(work?.visible({ ...context, personal: false }), false);
  }
});

void test('every role can open Messages and People, with or without an organization', () => {
  for (const [role, menu] of Object.entries(roleMenus))
    assert.ok(menu.includes('messages'), role);
  const alone = { ...member([], []), organizationId: null, operationId: null };
  assert.ok(menuDestinations(alone).some((item) => item.id === 'messages'));
  assert.ok(
    destinationDefinitions.find((item) => item.id === 'people')?.visible(alone),
  );
});

void test('no two items that can share a menu have the same icon', () => {
  const ids = new Set(Object.values(roleMenus).flat());
  const icons = destinationDefinitions
    .filter((item) => ids.has(item.id))
    .map((item) => item.icon);
  assert.equal(icons.length, ids.size);
  assert.deepEqual(
    icons.filter((icon, index) => icons.indexOf(icon) !== index),
    [],
  );
});

void test('a registrar who reads attendance has the front desk in the menu', () => {
  const desk = (capabilities: string[]) =>
    menuDestinations(member(['registrar'], capabilities))
      .filter((item) => item.id === 'front-desk')
      .map((item) => item.label);
  assert.deepEqual(desk(['write_enrollment', 'read_attendance']), [
    'Front desk',
  ]);
  assert.deepEqual(desk(['write_enrollment']), []);
});

void test('the phone bar holds four items from the role’s own menu', () => {
  for (const [role, items] of Object.entries(phoneMenus)) {
    assert.equal(new Set(items).size, 4, role);
    assert.equal(items[0], 'home', role);
    const menu = roleMenus[role as keyof typeof roleMenus];
    for (const id of items) assert.ok(menu.includes(id), `${role}: ${id}`);
  }
  const labels = (context: NavigationContext) =>
    phoneDestinations(context).map((item) => item.label);
  const guardian = member(['guardian'], ['guardian_relationship']);
  assert.deepEqual(labels(guardian), [
    'Home',
    'My Family',
    'Calendar',
    'Messages',
  ]);
  // With several roles, the first one decides, as it does for Home.
  assert.deepEqual(
    labels(
      member(
        ['teacher', 'guardian'],
        ['read_learner', 'write_gradebook', 'guardian_relationship'],
      ),
    ),
    ['Home', 'Work queue', 'My Teaching', 'Messages'],
  );
  // An item the workspace does not offer gives way to the next in the menu.
  assert.deepEqual(labels({ ...guardian, personal: false, calendar: false }), [
    'Home',
    'My Family',
    'Calendar',
    'Discover',
  ]);
});
