import type { ProductIconName } from '@becomuna/brentwood';
import { hasWorkspaceExperience } from '@becomuna/sdk';
import { matchPath } from 'react-router-dom';
import type { SessionData } from './lib/session.js';
import { calendarSources } from './lib/calendar-sources.js';
import { isPersonalContext } from './lib/personal-context.js';

/**
 * The workspace navigation model as data, following Brentwood's navigation
 * model standard (brentwood docs/engineering/NAVIGATION-MODEL.md): destinations,
 * each shown when the workspace can use it and owning the routes that keep it
 * current, and one short menu for each role. Presentation only: canonical API
 * authorization is unchanged.
 */
/** The facts about a session that decide which destinations it sees. */
export interface NavigationContext {
  readonly organizationId: string | null;
  readonly operationId: string | null;
  readonly personal: boolean;
  readonly roles: readonly string[];
  readonly capabilities: readonly string[];
  readonly can: (capability: string) => boolean;
  readonly canAny: (pattern: RegExp) => boolean;
  readonly experience: (
    kind: Parameters<typeof hasWorkspaceExperience>[1],
  ) => boolean;
  readonly calendar: boolean;
}

export interface NavigationDestinationDefinition {
  readonly id: string;
  readonly label: string;
  /** No two destinations that can share a menu have the same icon. */
  readonly icon: ProductIconName;
  /** The destination's own address; its subpaths are owned by prefix. */
  readonly href: (context: NavigationContext) => string;
  readonly visible: (context: NavigationContext) => boolean;
  /**
   * Route patterns outside `href` that this destination owns, so their pages
   * keep it current (for example a session page owns by Sessions).
   */
  readonly owns?: readonly string[];
  /**
   * Opened from Home, from another page or from the account menu, so it is
   * found by search but listed in a menu only when a role's menu names it.
   */
  readonly elsewhere?: true;
}

const always = () => true;
const fixed = (href: string) => () => href;
const organizationPath =
  (suffix: string) =>
  ({ organizationId }: NavigationContext) =>
    `/organizations/${organizationId ?? ''}${suffix}`;
const inOrganization =
  (rule: (context: NavigationContext) => boolean = always) =>
  (context: NavigationContext) =>
    Boolean(context.organizationId) && rule(context);

const learner = (context: NavigationContext) => context.experience('learner');
const manages = (context: NavigationContext) =>
  context.can('manage_organization');
const programs = (context: NavigationContext) =>
  context.can('write_catalog') || context.can('write_enrollment');
const registrar = (context: NavigationContext) =>
  context.canAny(/^(read|write|issue)_academic_record$/) ||
  context.canAny(/^(read|write)_attendance$/);
const studentServices = (context: NavigationContext) =>
  context.canAny(
    /^(read|write)_(custody_status|safeguarding|student_health|student_support)$/,
  );

const personal = (context: NavigationContext) => context.personal;
const family = (context: NavigationContext) => context.experience('family');
const safeguarding = (context: NavigationContext) =>
  context.personal &&
  Boolean(context.operationId) &&
  context.can('write_safeguarding');

/** Every destination. `More` lists them in this order. */
export const destinationDefinitions: readonly NavigationDestinationDefinition[] =
  [
    {
      id: 'home',
      label: 'Home',
      icon: 'home',
      href: fixed('/'),
      visible: always,
    },
    {
      id: 'messages',
      label: 'Messages',
      icon: 'communication',
      href: fixed('/messages'),
      // Conversations belong to the person, with or without an organization.
      visible: personal,
    },
    {
      id: 'documents',
      label: 'Documents',
      icon: 'document',
      href: fixed('/documents'),
      visible: personal,
      // Opened from search; each role's menu was set by the product owner.
      elsewhere: true,
    },
    {
      id: 'intelligence',
      label: 'Reports',
      icon: 'reporting',
      href: fixed('/intelligence'),
      visible: always,
      elsewhere: true,
    },
    {
      id: 'reports',
      label: 'My reports',
      icon: 'evidence',
      href: fixed('/reports'),
      visible: always,
      elsewhere: true,
    },
    {
      id: 'site-settings',
      label: 'Site settings',
      icon: 'site',
      href: fixed('/site/settings'),
      owns: [
        '/organizations/:organizationId/sites/:siteId/settings',
        '/organizations/:organizationId/sites/:siteId/settings/:section',
        '/organizations/:organizationId/sites/:siteId/launch',
        '/organizations/:organizationId/operations/:operationId/sites/:siteId/*',
        // The organization record and what opens from it.
        '/organizations',
        '/organizations/:organizationId',
        '/organizations/:organizationId/campaigns/:campaignId',
        '/organizations/:organizationId/billing/:invoiceId',
        '/organizations/:organizationId/professional-services',
      ],
      visible: inOrganization(manages),
    },
    {
      id: 'create-site',
      label: 'Create a site',
      icon: 'site',
      href: fixed('/site/new'),
      visible: always,
      // Opened from the organization's Sites and the sign-in page.
      elsewhere: true,
    },
    {
      id: 'calendar',
      label: 'Calendar',
      icon: 'calendar',
      href: fixed('/calendar'),
      visible: (context) =>
        context.personal || context.calendar || Boolean(context.operationId),
    },
    {
      id: 'learning',
      label: 'My Learning',
      icon: 'class',
      href: fixed('/learning'),
      owns: ['/learning/course-changes', '/learning/field-trips'],
      visible: learner,
    },
    {
      id: 'classroom-connect',
      label: 'Classroom Connect',
      icon: 'class',
      href: fixed('/learning/classroom-connect'),
      visible: learner,
      elsewhere: true,
    },
    {
      id: 'learning-assignments',
      label: 'Assignments',
      icon: 'assignment',
      href: fixed('/learning/assignments'),
      visible: learner,
    },
    {
      id: 'learning-grades',
      label: 'Released grades',
      icon: 'evidence',
      href: fixed('/learning/grades'),
      visible: learner,
      elsewhere: true,
    },
    {
      id: 'family',
      label: 'My Family',
      icon: 'conference',
      href: fixed('/family'),
      visible: (context) => context.experience('family'),
    },
    {
      id: 'people',
      label: 'People',
      icon: 'people',
      href: fixed('/people'),
      owns: ['/organizations/:organizationId/people/*'],
      // People belongs to the person: everyone has one, whatever their
      // workspace, holding their own circles and their organizations' people.
      visible: () => true,
    },
    {
      id: 'conferences',
      label: 'Conferences',
      icon: 'calendar',
      href: fixed('/conferences'),
      visible: (context) =>
        context.experience('family') || context.can('write_conference'),
      // Reached from Calendar, a child or a booking notification.
      elsewhere: true,
    },
    {
      id: 'discover',
      label: 'Discover',
      icon: 'search',
      href: fixed('/discover'),
      visible: (context) =>
        Boolean(context.organizationId) ||
        context.experience('learner') ||
        context.experience('family'),
    },
    {
      id: 'funding',
      label: 'Funding',
      icon: 'overview',
      href: organizationPath('?section=finance&view=funding'),
      visible: inOrganization(
        (context) => context.can('write_finance') || manages(context),
      ),
      // A view of Finance on the organization record.
      elsewhere: true,
    },
    {
      id: 'professional-services',
      label: 'Professional services',
      icon: 'overview',
      href: organizationPath('/professional-services'),
      owns: ['/organizations/:organizationId/professional-services/*'],
      visible: inOrganization((context) => context.can('write_enrollment')),
      // Opened from People and partners on the organization record.
      elsewhere: true,
    },
    {
      id: 'billing',
      label: 'Finance',
      icon: 'billing',
      href: organizationPath('?section=finance'),
      owns: ['/organizations/:organizationId/billing/*'],
      visible: inOrganization((context) =>
        context.canAny(/^(read|write)_finance$/),
      ),
      // In the finance menu; others open it from the organization record.
      elsewhere: true,
    },
    {
      id: 'platform-accounts',
      label: 'Accounts',
      icon: 'user',
      href: fixed('/platform/accounts'),
      visible: (context) => context.can('administer_accounts'),
    },
    {
      id: 'platform-launch-approvals',
      label: 'Launch approvals',
      icon: 'milestone',
      href: fixed('/platform/launch-approvals'),
      visible: (context) => context.can('approve_site_launch'),
    },
    {
      id: 'platform-ask',
      label: 'Ask settings',
      icon: 'ai',
      href: fixed('/platform/ask'),
      visible: (context) => context.can('manage_ask_settings'),
    },
    {
      id: 'surveys',
      label: 'Surveys',
      icon: 'overview',
      href: organizationPath('?section=communications&view=surveys'),
      visible: inOrganization(manages),
      elsewhere: true,
    },
    {
      id: 'campaigns',
      label: 'Campaigns',
      icon: 'overview',
      href: organizationPath('?section=communications'),
      visible: inOrganization(manages),
      elsewhere: true,
    },
    {
      id: 'marketplace',
      label: 'Marketplace',
      icon: 'favorite',
      href: fixed('/marketplace'),
      // The curriculum library authority the marketplace read requires.
      visible: inOrganization(
        (context) =>
          manages(context) ||
          context.canAny(/^(write_catalog|write_finance|read_finance)$/),
      ),
    },
    {
      id: 'website-templates',
      label: 'Website templates',
      icon: 'site',
      href: fixed('/website-templates'),
      visible: inOrganization(manages),
      // Opened from the site's website.
      elsewhere: true,
    },
    {
      id: 'organizations',
      label: 'Organizations',
      icon: 'organization',
      href: fixed('/organizations'),
      visible: (context) =>
        manages(context) || context.can('establish_organization'),
      // Opened from My organizations and from an organization's record.
      elsewhere: true,
    },
    {
      id: 'teaching',
      label: 'My Teaching',
      icon: 'workshop',
      href: fixed('/teaching'),
      visible: (context) =>
        context.experience('instructional') && context.experience('teacher'),
    },
    {
      id: 'work',
      label: 'Work queue',
      icon: 'assessment',
      href: fixed('/work'),
      owns: ['/assessment-scoring/:scoringAssignmentId'],
      visible: (context) => context.personal,
    },
    {
      id: 'facilitation',
      label: 'My Sessions',
      icon: 'session',
      href: fixed('/facilitation'),
      visible: (context) => context.experience('instructional'),
      owns: ['/sessions/*'],
    },
    {
      id: 'program-overview',
      label: 'Programs',
      icon: 'program',
      href: fixed('/programs'),
      // Offerings, where they run and their prices open from their program.
      owns: ['/catalog/*', '/deployments/*', '/completion'],
      visible: programs,
    },
    {
      id: 'curriculum',
      label: 'Curriculum',
      icon: 'document',
      href: fixed('/curriculum'),
      visible: programs,
    },
    {
      id: 'classes',
      label: 'Classes',
      icon: 'class',
      href: fixed('/classes'),
      visible: programs,
      // Reached from Programs.
      elsewhere: true,
    },
    {
      id: 'enrollments',
      label: 'Enrollment',
      icon: 'studyGroup',
      href: fixed('/enrollments'),
      visible: programs,
      // In the registrar's menu; site leaders open it from Site settings.
      elsewhere: true,
    },
    {
      id: 'registrar',
      label: 'Student records',
      icon: 'evidence',
      href: fixed('/registrar'),
      owns: ['/registrar/school-year', '/field-trips'],
      visible: registrar,
      // In the registrar's menu; site leaders open it from Site settings.
      elsewhere: true,
    },
    {
      id: 'front-desk',
      label: 'Front desk',
      icon: 'check',
      // The first section of the Attendance page.
      href: fixed('/attendance'),
      visible: (context) => context.can('read_attendance'),
      elsewhere: true,
    },
    {
      id: 'attendance',
      label: 'Official attendance',
      icon: 'calendar',
      href: fixed('/attendance'),
      owns: ['/site-day'],
      visible: registrar,
      // Reached from Student records and the Work queue.
      elsewhere: true,
    },
    {
      id: 'learning-hours',
      label: 'Learning hours',
      icon: 'calendar',
      href: fixed('/learning-hours'),
      visible: manages,
      // Opened from Site settings and the Work queue.
      elsewhere: true,
    },
    {
      id: 'student-services',
      label: 'Student services',
      icon: 'help',
      href: fixed('/student-services'),
      visible: studentServices,
      // In the student services menu; others open it from Site settings.
      elsewhere: true,
    },
    ...(
      [
        ['settings', 'All settings', 'settings', '/me/settings', personal],
        [
          'settings-profile',
          'My profile',
          'user',
          '/me/settings/profile',
          personal,
        ],
        [
          'settings-security',
          'Sign-in & security',
          'security',
          '/me/settings/security',
          personal,
        ],
        [
          'settings-appearance',
          'Appearance',
          'appearance',
          '/me/settings/appearance',
          personal,
        ],
        [
          'settings-language',
          'Language & region',
          'language',
          '/me/settings/language',
          personal,
        ],
        [
          'settings-accessibility',
          'Accessibility',
          'accessibility',
          '/me/settings/accessibility',
          personal,
        ],
        [
          'settings-notifications',
          'Notification settings',
          'notifications',
          '/me/settings/notifications',
          personal,
        ],
        [
          'settings-calendar',
          'Calendar & scheduling',
          'calendar',
          '/me/settings/calendar',
          personal,
        ],
        [
          'settings-organizations',
          'My organizations',
          'organization',
          '/me/settings/organizations',
          personal,
        ],
        [
          'settings-activity',
          'My activity',
          'evidence',
          '/me/settings/activity',
          personal,
        ],
        [
          'settings-data',
          'Your data',
          'security',
          '/me/settings/data',
          personal,
        ],
      ] as const
    ).map(
      ([id, label, icon, href, visible]): NavigationDestinationDefinition => ({
        id,
        label,
        icon,
        href: fixed(href),
        visible,
        elsewhere: true,
      }),
    ),
    {
      id: 'settings-purchases',
      label: 'Purchases & receipts',
      icon: 'billing',
      href: fixed('/me/settings/purchases'),
      owns: ['/me/purchases/*'],
      visible: personal,
      elsewhere: true,
    },
    {
      id: 'settings-family',
      label: 'Family & dependents',
      icon: 'people',
      href: fixed('/me/settings/family'),
      visible: (context) => context.personal && family(context),
      elsewhere: true,
    },
    ...(
      [
        [
          'professional-profile',
          'Professional profile',
          'user',
          '/me/professional-profile',
          personal,
        ],
        [
          'role-invitation',
          'Accept a role invitation',
          'add',
          '/me/role-invitation',
          personal,
        ],
      ] as const
    ).map(
      ([id, label, icon, href, visible]): NavigationDestinationDefinition => ({
        id,
        label,
        icon,
        href: fixed(href),
        visible,
        elsewhere: true,
      }),
    ),
    ...(
      [
        [
          'organization-record',
          'Organization overview',
          'organization',
          '',
          manages,
        ],
        [
          'organization-relationships',
          'Partners and networks',
          'organization',
          '?section=partners',
          manages,
        ],
        [
          'organization-classification',
          'Classification',
          'overview',
          '?section=settings&view=classification',
          manages,
        ],
        [
          'organization-announcements',
          'Announcements',
          'notifications',
          '?section=communications&view=announcements',
          manages,
        ],
        [
          'organization-alerts',
          'Urgent alerts',
          'notifications',
          '?section=communications&view=alerts',
          manages,
        ],
        [
          'organization-go-links',
          'Go links',
          'share',
          '?section=settings&view=go-links',
          manages,
        ],
        [
          'organization-settings',
          'Organization settings',
          'settings',
          '?section=settings',
          manages,
        ],
      ] as const
    ).map(
      ([id, label, icon, href, visible]): NavigationDestinationDefinition => ({
        id,
        label,
        icon,
        href: organizationPath(href),
        visible: inOrganization(visible),
        elsewhere: true,
      }),
    ),
    {
      id: 'learning-support',
      label: 'My support and wellbeing',
      icon: 'help',
      href: fixed('/learning/support'),
      visible: learner,
    },
    {
      id: 'safeguarding',
      label: 'Safeguarding',
      icon: 'security',
      href: fixed('/student-services/safeguarding'),
      visible: safeguarding,
    },
    ...(
      [
        [
          'learning-attendance',
          'My attendance',
          'calendar',
          '/learning/attendance',
          learner,
        ],
        [
          'learning-records',
          'My academic records',
          'evidence',
          '/learning/records',
          learner,
        ],
        [
          'learning-report-cards',
          'My report cards',
          'assessment',
          '/learning/report-cards',
          learner,
        ],
        [
          'learning-credentials',
          'My certificates and badges',
          'milestone',
          '/learning/credentials',
          learner,
        ],
        [
          'family-support',
          'Family support and wellbeing',
          'help',
          '/family/support',
          family,
        ],
        ['help', 'Help with your account', 'help', '/help', always],
        ['privacy', 'Privacy notice', 'document', '/privacy', always],
        ['terms', 'Terms of use', 'document', '/terms', always],
      ] as const
    ).map(
      ([id, label, icon, href, visible]): NavigationDestinationDefinition => ({
        id,
        label,
        icon,
        href: fixed(href),
        visible,
        elsewhere: true,
      }),
    ),
  ];

export type WorkspaceRole =
  | 'site-leader'
  | 'registrar'
  | 'teacher'
  | 'facilitator'
  | 'family'
  | 'learner'
  | 'student-services'
  | 'finance'
  | 'executive'
  | 'platform'
  | 'member';

/**
 * The menu for each role, approved by the product owner on 2026-12-27
 * (docs/development/intake/product-cohesion/PLACEMENT-MAP.md). Facilitators
 * open the Work queue from Home. Front desk joined the registrar's menu on
 * 2026-12-30, also approved by the product owner.
 */
export const roleMenus: Readonly<Record<WorkspaceRole, readonly string[]>> = {
  'site-leader': [
    'home',
    'work',
    'people',
    'program-overview',
    'curriculum',
    'marketplace',
    'site-settings',
    'calendar',
    'messages',
  ],
  registrar: [
    'home',
    'work',
    'front-desk',
    'enrollments',
    'registrar',
    'people',
    'calendar',
    'messages',
  ],
  teacher: ['home', 'work', 'teaching', 'calendar', 'messages'],
  facilitator: ['home', 'facilitation', 'people', 'calendar', 'messages'],
  family: ['home', 'family', 'calendar', 'messages', 'discover'],
  learner: [
    'home',
    'learning',
    'learning-assignments',
    'calendar',
    'messages',
    'discover',
  ],
  'student-services': ['home', 'student-services', 'calendar', 'messages'],
  finance: ['home', 'billing', 'calendar', 'messages'],
  executive: ['home', 'intelligence', 'calendar', 'messages'],
  platform: [
    'home',
    'platform-accounts',
    'platform-launch-approvals',
    'platform-ask',
    'intelligence',
    'calendar',
    'messages',
  ],
  member: ['home', 'calendar', 'messages', 'discover'],
};

/** How many destinations the phone bar holds beside More. */
export const phoneMenuSize = 4;

/**
 * The bar at the bottom of a phone, for each role: the places used most often.
 * The rest of the role's menu stays under More.
 */
export const phoneMenus: Readonly<Record<WorkspaceRole, readonly string[]>> = {
  'site-leader': ['home', 'work', 'people', 'messages'],
  registrar: ['home', 'work', 'enrollments', 'registrar'],
  teacher: ['home', 'work', 'teaching', 'messages'],
  facilitator: ['home', 'facilitation', 'calendar', 'messages'],
  family: ['home', 'family', 'calendar', 'messages'],
  learner: ['home', 'learning', 'learning-assignments', 'messages'],
  'student-services': ['home', 'student-services', 'calendar', 'messages'],
  finance: ['home', 'billing', 'calendar', 'messages'],
  executive: ['home', 'intelligence', 'calendar', 'messages'],
  platform: [
    'home',
    'platform-accounts',
    'platform-launch-approvals',
    'messages',
  ],
  member: ['home', 'calendar', 'messages', 'discover'],
};

/** One order for every menu, so a person with several roles gets one menu. */
const menuOrder: readonly string[] = [
  'home',
  'work',
  'learning',
  'learning-assignments',
  'family',
  'teaching',
  'facilitation',
  'front-desk',
  'enrollments',
  'registrar',
  'people',
  'student-services',
  'program-overview',
  'curriculum',
  'marketplace',
  'site-settings',
  'billing',
  'platform-accounts',
  'platform-launch-approvals',
  'platform-ask',
  'intelligence',
  'calendar',
  'messages',
  'discover',
];

/** Pages that have no menu place or other entry yet, folded by default. */
export const moreGroup = { id: 'more', label: 'More' } as const;

/**
 * The roles the selected workspace gives the person, most administrative
 * first. The first one decides which Home opens. Student services and finance
 * have menus of their own only where no broader role already covers them.
 */
export function workspaceRoles(
  context: NavigationContext,
): readonly WorkspaceRole[] {
  const named = (pattern: RegExp) =>
    context.roles.some((role) => pattern.test(role));
  const instructional = context.experience('instructional');
  const teacher = context.experience('teacher') || context.experience('scorer');
  const siteLeader = Boolean(context.organizationId) && manages(context);
  const registrarRole =
    named(/registrar/i) ||
    // Whoever leads may do a registrar's work and keeps their own menu.
    (!siteLeader &&
      context.canAny(/^((write|issue)_academic_record|write_enrollment)$/));
  const broad = siteLeader || registrarRole;
  const platform =
    context.can('administer_accounts') || context.can('approve_site_launch');
  const roles: WorkspaceRole[] = [
    ...(platform ? (['platform'] as const) : []),
    ...(siteLeader ? (['site-leader'] as const) : []),
    ...(registrarRole ? (['registrar'] as const) : []),
    ...(teacher ? (['teacher'] as const) : []),
    ...(instructional && !teacher ? (['facilitator'] as const) : []),
    ...(family(context) ? (['family'] as const) : []),
    // Staff may read learners; that alone does not make them a learner.
    ...(named(/learner|student/i) ||
    (learner(context) && !instructional && !broad)
      ? (['learner'] as const)
      : []),
    ...(!broad && !instructional && studentServices(context)
      ? (['student-services'] as const)
      : []),
    ...(!broad && context.canAny(/^(read|write)_finance$/)
      ? (['finance'] as const)
      : []),
    ...(named(/executive/i) ? (['executive'] as const) : []),
  ];
  return roles.length ? roles : ['member'];
}

/** The menu for the person's roles: the union, once each, in one order. */
export function menuDestinations(
  context: NavigationContext,
): readonly NavigationDestinationDefinition[] {
  const roles = workspaceRoles(context);
  const named = new Set(roles.flatMap((role) => roleMenus[role]));
  // A site leader's items open for whoever manages the organization.
  const managed = new Set(
    roles.includes('site-leader') ? roleMenus['site-leader'] : [],
  );
  return menuOrder.flatMap((id) => {
    const destination = destinationDefinitions.find((item) => item.id === id);
    return destination &&
      named.has(id) &&
      (managed.has(id) || destination.visible(context))
      ? [destination]
      : [];
  });
}

export type MenuGroup = {
  id: string;
  label?: string;
  items: readonly NavigationDestinationDefinition[];
};

const ownLifeRoles: readonly WorkspaceRole[] = ['family', 'learner'];

/**
 * The menu in groups. Someone who works here and also has children or classes
 * of their own sees "Work" and "Family" (or "Learning") apart, with what both
 * share listed once around them. Everyone else has one plain list.
 */
export function menuGroups(context: NavigationContext): readonly MenuGroup[] {
  const menu = menuDestinations(context);
  const roles = workspaceRoles(context);
  const own = roles.filter((role) => ownLifeRoles.includes(role));
  const work = roles.filter((role) => !ownLifeRoles.includes(role));
  if (!own.length || !work.length) return [{ id: 'menu', items: menu }];
  const inMenus = (named: readonly WorkspaceRole[], id: string) =>
    named.some((role) => roleMenus[role].includes(id));
  const home = menu.filter((item) => item.id === 'home');
  const workOnly = menu.filter((item) => !inMenus(own, item.id));
  const ownOnly = menu.filter((item) => !inMenus(work, item.id));
  const shared = menu.filter(
    (item) =>
      !home.includes(item) &&
      !workOnly.includes(item) &&
      !ownOnly.includes(item),
  );
  return [
    { id: 'menu', items: home },
    { id: 'menu-work', label: 'Work', items: workOnly },
    {
      id: 'menu-own',
      label: own.includes('family')
        ? own.includes('learner')
          ? 'Family and learning'
          : 'Family'
        : 'Learning',
      items: ownOnly,
    },
    { id: 'menu-shared', items: shared },
  ].filter((group) => group.items.length);
}

/**
 * The phone bar for the person's first role, which also decides their Home.
 * A place the workspace does not offer gives its position to the next menu
 * item.
 */
export function phoneDestinations(
  context: NavigationContext,
): readonly NavigationDestinationDefinition[] {
  const menu = menuDestinations(context);
  const [role = 'member'] = workspaceRoles(context);
  const chosen = phoneMenus[role].flatMap((id) =>
    menu.filter((item) => item.id === id),
  );
  return [...chosen, ...menu.filter((item) => !chosen.includes(item))].slice(
    0,
    phoneMenuSize,
  );
}

/**
 * Routes reached from the shell rather than the left navigation: the account
 * menu, the notification bell, links inside other pages, and redirects.
 * Every other registered route is owned by a destination.
 */
export const shellOwnedRoutes: readonly string[] = [
  '/start',
  '/start/family',
  '/start/student',
  '/start/staff',
  '/me/activity',
  '/ask',
  '/notifications',
  '/notifications/:notificationId',
  '/purchases/:outcome',
  '/finance/payout-return',
  '/surveys/:invitationId',
  '/program-invitations/:token',
  '/register/:classId',
  '/alerts/:alertId',
  '/student',
  '/student/*',
  '/guardian/*',
  '/teacher/gradebook',
  '/enrichment',
  '/class/:classId',
  '/o/:organizationSlug/:siteSlug/*',
];

export function navigationContext(session: SessionData): NavigationContext {
  const capabilities = session.workspace.capabilities;
  const organizationId = session.workspace.organizationId || null;
  return {
    organizationId,
    operationId: session.workspace.operationId || null,
    personal: isPersonalContext(session),
    roles: session.workspace.roles,
    capabilities,
    can: (capability) => capabilities.includes(capability),
    canAny: (pattern) => capabilities.some((item) => pattern.test(item)),
    experience: (kind) => hasWorkspaceExperience(session.workspace, kind),
    calendar:
      Boolean(organizationId) &&
      calendarSources(capabilities, session.workspace.roles).length > 0,
  };
}

function hrefPath(href: string) {
  return href.split(/[?#]/)[0] ?? href;
}

/** Whether a destination's own address covers the path, and how specifically. */
export function prefixScore(pathname: string, href: string) {
  const path = hrefPath(href);
  if (path === '/') return pathname === '/' ? 2 : 0;
  return pathname === path || pathname.startsWith(`${path}/`)
    ? path.length + 1
    : 0;
}

/** Whether a route pattern is one the destination owns outside its address. */
export function ownsPath(
  destination: Pick<NavigationDestinationDefinition, 'owns'>,
  pathname: string,
) {
  return (destination.owns ?? []).some((pattern) =>
    Boolean(matchPath(pattern, pathname)),
  );
}
