import type { ProductIconName } from '@becomuna/brentwood';
import { hasWorkspaceExperience } from '@becomuna/sdk';
import { matchPath } from 'react-router-dom';
import type { SessionData } from './lib/session.js';
import { calendarSources } from './lib/calendar-sources.js';
import { isPersonalContext } from './lib/personal-context.js';

/**
 * The workspace navigation model as data, following Brentwood's navigation
 * model standard (brentwood docs/engineering/NAVIGATION-MODEL.md): groups of
 * destinations, each shown when the workspace can use it, and each owning
 * the routes that keep it current. Presentation only: canonical API
 * authorization is unchanged.
 */
export type NavigationGroupId =
  'workspace' | 'instructional' | 'programs' | 'student-records';

export interface NavigationGroupDefinition {
  readonly id: NavigationGroupId;
  readonly label: string;
}

/** The facts about a session that decide which destinations it sees. */
export interface NavigationContext {
  readonly organizationId: string | null;
  readonly operationId: string | null;
  readonly personal: boolean;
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
      id: 'create-site',
      group: 'workspace',
      label: 'Create a site',
      icon: 'site',
      href: fixed('/site/new'),
      visible: always,
    },
    {
      id: 'personal-events',
      group: 'workspace',
      label: 'My Events',
      icon: 'calendar',
      href: fixed('/me/events'),
      visible: (context) => context.personal,
    },
    {
      id: 'personal-calendar',
      group: 'workspace',
      label: 'My Calendar',
      icon: 'calendar',
      href: fixed('/me/calendar'),
      visible: (context) => context.personal,
    },
    {
      id: 'organization-events',
      group: 'workspace',
      label: 'Events',
      icon: 'calendar',
      href: fixed('/events'),
      visible: (context) =>
        Boolean(context.operationId) &&
        (context.can('manage_organization') || context.can('write_event')),
    },
    {
      id: 'calendar',
      group: 'workspace',
      label: 'Workspace calendar',
      icon: 'calendar',
      href: fixed('/calendar'),
      visible: (context) => context.calendar,
    },
    {
      id: 'school-calendar',
      group: 'workspace',
      label: 'School calendar',
      icon: 'calendar',
      href: fixed('/school-calendar'),
      visible: (context) => Boolean(context.operationId),
    },
    {
      id: 'learning',
      group: 'workspace',
      label: 'My Learning',
      icon: 'class',
      href: fixed('/learning'),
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
      visible: (context) => context.experience('family'),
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
      visible: registrar,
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
  ];

/**
 * Routes reached from the shell rather than the left navigation: the account
 * menu, the notification bell, links inside other pages, and redirects.
 * Every other registered route is owned by a destination.
 */
export const shellOwnedRoutes: readonly string[] = [
  '/me/role-invitation',
  '/me/professional-profile',
  '/me/settings/*',
  '/me/activity',
  '/me/purchases/*',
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
  // Public documents, linked from account access and readable signed out.
  '/privacy',
  '/terms',
  '/help',
];

export function navigationContext(session: SessionData): NavigationContext {
  const capabilities = session.workspace.capabilities;
  const organizationId = session.workspace.organizationId || null;
  return {
    organizationId,
    operationId: session.workspace.operationId || null,
    personal: isPersonalContext(session),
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
