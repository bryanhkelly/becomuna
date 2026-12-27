import type { ProductIconName } from '@becomuna/brentwood';
import { hasWorkspaceExperience } from '@becomuna/sdk';
import { matchPath } from 'react-router-dom';
import type { SessionData } from './lib/session.js';
import { calendarSources } from './lib/calendar-sources.js';
import { isPersonalContext } from './lib/personal-context.js';
import { canReadSupport } from './lib/student-support.js';

/**
 * The workspace navigation model as data, following Brentwood's navigation
 * model standard (brentwood docs/engineering/NAVIGATION-MODEL.md): groups of
 * destinations, each shown when the workspace can use it, and each owning
 * the routes that keep it current. Presentation only: canonical API
 * authorization is unchanged.
 */
export type NavigationGroupId =
  | 'workspace'
  | 'instructional'
  | 'programs'
  | 'student-records'
  | 'personal'
  | 'unplaced'
  | 'other-roles';

export interface NavigationGroupDefinition {
  readonly id: NavigationGroupId;
  readonly label: string;
}

/** The facts about a session that decide which destinations it sees. */
export interface NavigationContext {
  readonly organizationId: string | null;
  readonly operationId: string | null;
  readonly personal: boolean;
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
  readonly group: NavigationGroupId;
  readonly label: string;
  readonly icon: ProductIconName;
  /** The destination's own address; its subpaths are owned by prefix. */
  readonly href: (context: NavigationContext) => string;
  readonly visible: (context: NavigationContext) => boolean;
  /**
   * Route patterns outside `href` that this destination owns, so their pages
   * keep it current (for example a session page owns by Sessions).
   */
  readonly owns?: readonly string[];
}

export const navigationGroups: readonly NavigationGroupDefinition[] = [
  { id: 'workspace', label: 'Workspace' },
  { id: 'instructional', label: 'Instructional workspace' },
  { id: 'programs', label: 'Program administration' },
  { id: 'student-records', label: 'Student records' },
  { id: 'personal', label: 'Personal settings' },
  // Temporary: screens that have no settled place in the navigation yet. Move
  // each into its own group as its place is decided, then remove this group.
  { id: 'unplaced', label: 'Not yet placed' },
  // Temporary: filled by `otherRoleDestinations`, never by a definition.
  { id: 'other-roles', label: 'Needs another role' },
];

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
const support = (context: NavigationContext) =>
  Boolean(context.operationId) && canReadSupport(context.capabilities);
const safeguarding = (context: NavigationContext) =>
  context.personal &&
  Boolean(context.operationId) &&
  context.can('write_safeguarding');
const onlineSales = (context: NavigationContext) => context.can('read_finance');

/** Every destination, in display order within its group. */
export const destinationDefinitions: readonly NavigationDestinationDefinition[] =
  [
    {
      id: 'home',
      group: 'workspace',
      label: 'Home',
      icon: 'home',
      href: fixed('/'),
      visible: always,
    },
    {
      id: 'messages',
      group: 'workspace',
      label: 'Messages',
      icon: 'overview',
      href: fixed('/messages'),
      visible: inOrganization((context) => context.personal),
    },
    {
      id: 'intelligence',
      group: 'workspace',
      label: 'My intelligence',
      icon: 'evidence',
      href: fixed('/intelligence'),
      visible: always,
    },
    {
      id: 'reports',
      group: 'workspace',
      label: 'My reports',
      icon: 'evidence',
      href: fixed('/reports'),
      visible: always,
    },
    {
      id: 'site-settings',
      group: 'workspace',
      label: 'Site settings',
      icon: 'settings',
      href: fixed('/site/settings'),
      owns: [
        '/organizations/:organizationId/sites/:siteId/settings',
        '/organizations/:organizationId/sites/:siteId/settings/:section',
      ],
      visible: inOrganization(manages),
    },
    {
      id: 'create-site',
      group: 'workspace',
      label: 'Create a site',
      icon: 'site',
      href: fixed('/site/new'),
      visible: always,
    },
    {
      id: 'calendar',
      group: 'workspace',
      label: 'Calendar',
      icon: 'calendar',
      href: fixed('/calendar'),
      visible: (context) =>
        context.personal || context.calendar || Boolean(context.operationId),
    },
    {
      id: 'learning',
      group: 'workspace',
      label: 'My Learning',
      icon: 'class',
      href: fixed('/learning'),
      owns: [
        '/learning/course-changes',
        '/learning/school',
        '/learning/field-trips',
      ],
      visible: learner,
    },
    {
      id: 'classroom-connect',
      group: 'workspace',
      label: 'Classroom Connect',
      icon: 'class',
      href: fixed('/learning/classroom-connect'),
      visible: learner,
    },
    {
      id: 'learning-assignments',
      group: 'workspace',
      label: 'Assignments',
      icon: 'assessment',
      href: fixed('/learning/assignments'),
      visible: learner,
    },
    {
      id: 'learning-grades',
      group: 'workspace',
      label: 'Released grades',
      icon: 'evidence',
      href: fixed('/learning/grades'),
      visible: learner,
    },
    {
      id: 'family',
      group: 'workspace',
      label: 'Family',
      icon: 'people',
      href: fixed('/family'),
      owns: [
        '/family/field-trips',
        '/family/enrichment',
        '/family/course-changes',
        '/family/records-transfer',
        '/family/health',
        '/family/credential-delivery',
      ],
      visible: (context) => context.experience('family'),
    },
    {
      id: 'people',
      group: 'workspace',
      label: 'People',
      icon: 'people',
      href: fixed('/people'),
      // People belongs to the person: everyone has one, whatever their
      // workspace, holding their own circles and their organizations' people.
      visible: () => true,
    },
    {
      id: 'conferences',
      group: 'workspace',
      label: 'Conferences',
      icon: 'calendar',
      href: fixed('/conferences'),
      visible: (context) =>
        context.experience('family') || context.can('write_conference'),
    },
    {
      id: 'discover',
      group: 'workspace',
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
      group: 'workspace',
      label: 'Funding',
      icon: 'overview',
      href: organizationPath('/funding'),
      owns: ['/organizations/:organizationId/funding/*'],
      visible: inOrganization(
        (context) => context.can('write_finance') || manages(context),
      ),
    },
    {
      id: 'professional-services',
      group: 'workspace',
      label: 'Professional services',
      icon: 'overview',
      href: organizationPath('/professional-services'),
      owns: ['/organizations/:organizationId/professional-services/*'],
      visible: inOrganization((context) => context.can('write_enrollment')),
    },
    {
      id: 'purchasing',
      group: 'workspace',
      label: 'Purchasing and licensing',
      icon: 'overview',
      href: organizationPath('/purchasing'),
      owns: ['/organizations/:organizationId/purchasing/*'],
      visible: inOrganization((context) => context.can('write_finance')),
    },
    {
      id: 'billing',
      group: 'workspace',
      label: 'Billing',
      icon: 'overview',
      href: organizationPath('/billing'),
      owns: ['/organizations/:organizationId/billing/*'],
      visible: inOrganization((context) => context.can('read_finance')),
    },
    {
      id: 'platform-accounts',
      group: 'workspace',
      label: 'Platform accounts',
      icon: 'organization',
      href: fixed('/platform/accounts'),
      visible: (context) => context.can('administer_accounts'),
    },
    {
      id: 'platform-launch-approvals',
      group: 'workspace',
      label: 'Launch approvals',
      icon: 'organization',
      href: fixed('/platform/launch-approvals'),
      visible: (context) => context.can('approve_site_launch'),
    },
    {
      id: 'surveys',
      group: 'workspace',
      label: 'Surveys',
      icon: 'overview',
      href: organizationPath('/surveys'),
      owns: ['/organizations/:organizationId/surveys/*'],
      visible: inOrganization(manages),
    },
    {
      id: 'campaigns',
      group: 'workspace',
      label: 'Campaigns',
      icon: 'overview',
      href: organizationPath('/campaigns'),
      owns: ['/organizations/:organizationId/campaigns/*'],
      visible: inOrganization(manages),
    },
    {
      id: 'marketplace',
      group: 'workspace',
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
      group: 'workspace',
      label: 'Website templates',
      icon: 'site',
      href: fixed('/website-templates'),
      visible: inOrganization(manages),
    },
    {
      id: 'organizations',
      group: 'workspace',
      label: 'Organizations',
      icon: 'organization',
      href: fixed('/organizations'),
      visible: (context) =>
        manages(context) || context.can('establish_organization'),
    },
    {
      id: 'teaching',
      group: 'instructional',
      label: 'Teaching Classes',
      icon: 'class',
      href: fixed('/teaching'),
      visible: (context) =>
        context.experience('instructional') && context.experience('teacher'),
    },
    {
      id: 'teaching-grades',
      group: 'instructional',
      label: 'Gradebook',
      icon: 'assessment',
      href: fixed('/teaching/gradebook'),
      owns: ['/assessment-scoring/:scoringAssignmentId'],
      visible: (context) =>
        context.experience('instructional') && context.experience('scorer'),
    },
    {
      id: 'facilitation',
      group: 'instructional',
      label: 'Sessions and room duties',
      icon: 'calendar',
      href: fixed('/facilitation'),
      visible: (context) => context.experience('instructional'),
      owns: ['/sessions/*'],
    },
    ...(
      [
        ['program-overview', 'Programs', 'overview', '/programs'],
        ['catalog', 'Catalog', 'program', '/catalog'],
        ['curriculum', 'Curriculum', 'evidence', '/curriculum'],
        ['deployments', 'Deployments', 'site', '/deployments'],
        ['classes', 'Classes', 'class', '/classes'],
        ['enrollments', 'Admissions and capacity', 'people', '/enrollments'],
        ['completion', 'Completion policy', 'assessment', '/completion'],
      ] as const
    ).map(([id, label, icon, href]): NavigationDestinationDefinition => ({
      id,
      group: 'programs',
      label,
      icon,
      href: fixed(href),
      visible: programs,
    })),
    {
      id: 'registrar',
      group: 'student-records',
      label: 'Registrar records',
      icon: 'evidence',
      href: fixed('/registrar'),
      owns: [
        '/registrar/school-year',
        '/registrar/course-changes',
        '/registrar/records-transfer',
        '/registrar/credential-delivery',
        '/registrar/health-review',
        '/registrar/diplomas',
        '/registrar/inquiries',
        '/field-trips',
        '/site-day',
      ],
      visible: registrar,
    },
    {
      id: 'enrichment',
      group: 'programs',
      label: 'Summer and after-school',
      icon: 'class',
      href: fixed('/enrichment'),
      visible: (context) =>
        programs(context) || family(context) || learner(context),
    },
    {
      id: 'attendance',
      group: 'student-records',
      label: 'Official attendance',
      icon: 'calendar',
      href: fixed('/attendance'),
      visible: registrar,
    },
    {
      id: 'student-services',
      group: 'student-records',
      label: 'Restricted services',
      icon: 'people',
      href: fixed('/student-services'),
      visible: studentServices,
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
        group: 'personal',
        label,
        icon,
        href: fixed(href),
        visible,
      }),
    ),
    {
      id: 'settings-purchases',
      group: 'personal',
      label: 'Purchases & receipts',
      icon: 'billing',
      href: fixed('/me/settings/purchases'),
      owns: ['/me/purchases/*'],
      visible: personal,
    },
    {
      id: 'settings-family',
      group: 'personal',
      label: 'Family & dependents',
      icon: 'people',
      href: fixed('/me/settings/family'),
      visible: (context) => context.personal && family(context),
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
        group: 'personal',
        label,
        icon,
        href: fixed(href),
        visible,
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
          'organization-people',
          'People and access',
          'people',
          '/people',
          manages,
        ],
        [
          'organization-relationships',
          'Networks and affiliations',
          'organization',
          '/relationships',
          manages,
        ],
        [
          'organization-classification',
          'Classification',
          'overview',
          '/classification',
          manages,
        ],
        [
          'organization-alerts',
          'Urgent alerts',
          'notifications',
          '/alerts',
          manages,
        ],
        ['organization-go-links', 'Go links', 'share', '/go-links', manages],
        [
          'organization-settings',
          'Organization settings',
          'settings',
          '/settings',
          manages,
        ],
        [
          'organization-online-sales',
          'Online sales',
          'billing',
          '/online-sales',
          onlineSales,
        ],
      ] as const
    ).map(
      ([id, label, icon, href, visible]): NavigationDestinationDefinition => ({
        id,
        group: 'unplaced',
        label,
        icon,
        href: organizationPath(href),
        visible: inOrganization(visible),
      }),
    ),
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
          'learning-support',
          'My support and wellbeing',
          'help',
          '/learning/support',
          learner,
        ],
        [
          'family-attendance',
          'Family attendance',
          'calendar',
          '/family/attendance',
          family,
        ],
        [
          'family-records',
          'Family academic records',
          'evidence',
          '/family/records',
          family,
        ],
        [
          'family-report-cards',
          'Family report cards',
          'assessment',
          '/family/report-cards',
          family,
        ],
        [
          'family-credentials',
          'Family certificates and badges',
          'milestone',
          '/family/credentials',
          family,
        ],
        [
          'family-support',
          'Family support and wellbeing',
          'help',
          '/family/support',
          family,
        ],
        [
          'support-caseload',
          'Support caseload',
          'people',
          '/student-services/support',
          support,
        ],
        [
          'safeguarding',
          'Safeguarding',
          'security',
          '/student-services/safeguarding',
          safeguarding,
        ],
        ['start-family', 'Family start', 'people', '/start/family', always],
        ['start-student', 'Student start', 'class', '/start/student', always],
        ['start-staff', 'Staff start', 'people', '/start/staff', always],
        ['help', 'Help with your account', 'help', '/help', always],
        ['privacy', 'Privacy notice', 'document', '/privacy', always],
        ['terms', 'Terms of use', 'document', '/terms', always],
      ] as const
    ).map(
      ([id, label, icon, href, visible]): NavigationDestinationDefinition => ({
        id,
        group: 'unplaced',
        label,
        icon,
        href: fixed(href),
        visible,
      }),
    ),
  ];

/**
 * A site administrator's navigation, after the Brentwood reference site leader
 * (apps/reference/primary-navigation.ts), at the product owner's direction with
 * Messages in place of Communications and Curriculum added. Every other destination they can see is listed under
 * `unassignedGroup`, folded by default.
 */
export const siteAdministrationDestinations: readonly {
  readonly id: string;
  readonly label?: string;
  readonly icon?: ProductIconName;
}[] = [
  { id: 'home' },
  { id: 'people' },
  { id: 'program-overview', icon: 'program' },
  { id: 'site-settings', label: 'Operations', icon: 'site' },
  { id: 'calendar' },
  { id: 'messages' },
  { id: 'curriculum', icon: 'class' },
  { id: 'marketplace' },
];

export const unassignedGroup = {
  id: 'unassigned-links',
  label: 'Unassigned links',
} as const;

/** Whoever manages the selected organization sees the site administration menu. */
export function isSiteAdministrator(context: NavigationContext) {
  return Boolean(context.organizationId) && manages(context);
}

/**
 * Temporary, at the product owner's direction: an organization administrator
 * acting for themselves also sees the screens their own roles do not open, so
 * every screen can be found and placed. Presentation only: each page still
 * shows its own unavailable state and the API still decides access.
 */
export function otherRoleDestinations(
  context: NavigationContext,
): readonly NavigationDestinationDefinition[] {
  if (!context.personal || !context.organizationId || !manages(context))
    return [];
  return destinationDefinitions.filter(
    (destination) => !destination.visible(context),
  );
}

/**
 * Routes reached from the shell rather than the left navigation: the account
 * menu, the notification bell, links inside other pages, and redirects.
 * Every other registered route is owned by a destination.
 */
export const shellOwnedRoutes: readonly string[] = [
  '/me/activity',
  '/notifications',
  '/purchases/:outcome',
  '/finance/payout-return',
  '/surveys/:invitationId',
  '/register/:classId',
  '/alerts/:alertId',
  '/student',
  '/student/*',
  '/guardian/*',
  '/teacher/gradebook',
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
