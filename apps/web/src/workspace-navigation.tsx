import { ProductIcon, type ProductNavigationGroup } from '@becomuna/brentwood';
import { hasWorkspaceExperience } from '@becomuna/sdk';
import type { SessionData } from './lib/session.js';
import { calendarSources } from './lib/calendar-sources.js';
import { isPersonalContext } from './lib/personal-context.js';

/** Presentation only: canonical API authorization remains unchanged. */
export function buildWorkspaceNavigation(
  session: SessionData,
  pathname: string,
): ProductNavigationGroup[] {
  return markCurrentDestination(
    registeredNavigation(session, pathname),
    pathname,
  );
}

function pathMatches(pathname: string, href: string) {
  const path = href.split(/[?#]/)[0] ?? href;
  if (path === '/') return pathname === '/';
  return pathname === path || pathname.startsWith(`${path}/`);
}

/**
 * Exactly one destination is current: the item whose own path (or one of its
 * registered detail paths) is the most specific match, so a detail page such
 * as /classes/:id highlights Classes and /organizations/:id/funding highlights
 * Funding rather than Organizations as well.
 */
export function markCurrentDestination(
  groups: ProductNavigationGroup[],
  pathname: string,
): ProductNavigationGroup[] {
  let best: { id: string; score: number } | undefined;
  for (const group of groups)
    for (const item of group.items) {
      const score = pathMatches(pathname, item.href)
        ? item.href.length + 1
        : item.current
          ? 1
          : 0;
      if (score > (best?.score ?? 0)) best = { id: item.id, score };
    }
  return groups.map((group) => ({
    ...group,
    items: group.items.map((item) => ({
      ...item,
      current: item.id === best?.id,
    })),
  }));
}

/** Every destination this session may open, for navigation search. */
export function navigationDestinations(
  groups: readonly ProductNavigationGroup[],
) {
  return groups.flatMap((group) =>
    group.items.map((item) => ({
      id: item.id,
      label: item.label,
      href: item.href,
      group: group.label ?? 'Workspace',
    })),
  );
}

function registeredNavigation(
  session: SessionData,
  pathname: string,
): ProductNavigationGroup[] {
  const canManageOrganizations = session.workspace.capabilities.includes(
    'manage_organization',
  );
  const canEstablishOrganizations = session.workspace.capabilities.includes(
    'establish_organization',
  );
  const canReadFinance =
    session.workspace.capabilities.includes('read_finance');
  const canRequestServices =
    session.workspace.capabilities.includes('write_enrollment');
  const canWriteFinance =
    session.workspace.capabilities.includes('write_finance');
  const canAdministerAccounts = session.workspace.capabilities.includes(
    'administer_accounts',
  );
  const canLearn = hasWorkspaceExperience(session.workspace, 'learner');
  const canViewPersonalActivity = isPersonalContext(session);
  const canTeach = hasWorkspaceExperience(session.workspace, 'teacher');
  const canScore = hasWorkspaceExperience(session.workspace, 'scorer');
  const instructional = hasWorkspaceExperience(
    session.workspace,
    'instructional',
  );
  const canUseFamily = hasWorkspaceExperience(session.workspace, 'family');
  const canAdministerPrograms =
    session.workspace.capabilities.includes('write_catalog') ||
    session.workspace.capabilities.includes('write_enrollment');
  const canUseConferences =
    canUseFamily || session.workspace.capabilities.includes('write_conference');
  const canUseRegistrarRecords = session.workspace.capabilities.some(
    (capability) =>
      /^(read|write|issue)_academic_record$/.test(capability) ||
      /^(read|write)_attendance$/.test(capability),
  );
  const canUseStudentServices = session.workspace.capabilities.some(
    (capability) =>
      /^(read|write)_(custody_status|safeguarding|student_health|student_support)$/.test(
        capability,
      ),
  );
  const canUseCalendar =
    Boolean(session.workspace.organizationId) &&
    calendarSources(session.workspace.capabilities, session.workspace.roles)
      .length > 0;
  return [
    {
      id: 'workspace',
      label: 'Workspace',
      items: [
        {
          id: 'home',
          label: 'Home',
          icon: <ProductIcon name="home" />,
          href: '/',
          current: pathname === '/',
        },
        ...(canViewPersonalActivity && session.workspace.organizationId
          ? [
              {
                id: 'messages',
                label: 'Messages',
                icon: <ProductIcon name="overview" />,
                href: '/messages',
                current: pathname === '/messages',
              },
            ]
          : []),
        {
          id: 'notifications',
          label: 'Notifications',
          icon: <ProductIcon name="overview" />,
          href: '/notifications',
          current: pathname === '/notifications',
        },
        {
          id: 'intelligence',
          label: 'My intelligence',
          icon: <ProductIcon name="evidence" />,
          href: '/intelligence',
          current: pathname.startsWith('/intelligence'),
        },
        {
          id: 'reports',
          label: 'My reports',
          icon: <ProductIcon name="evidence" />,
          href: '/reports',
          current: pathname.startsWith('/reports'),
        },
        {
          id: 'create-site',
          label: 'Create a site',
          icon: <ProductIcon name="site" />,
          href: '/site/new',
          current: pathname === '/site/new',
        },
        ...(canViewPersonalActivity
          ? [
              {
                id: 'personal-activity',
                label: 'My Activity',
                icon: <ProductIcon name="evidence" />,
                href: '/me/activity',
                current: pathname === '/me/activity',
              },
              {
                id: 'personal-purchases',
                label: 'My Purchases',
                icon: <ProductIcon name="evidence" />,
                href: '/me/purchases',
                current:
                  pathname === '/me/purchases' ||
                  pathname.startsWith('/me/purchases/'),
              },
              {
                id: 'personal-events',
                label: 'My Events',
                icon: <ProductIcon name="calendar" />,
                href: '/me/events',
                current: pathname === '/me/events',
              },
              {
                id: 'personal-calendar',
                label: 'My Calendar',
                icon: <ProductIcon name="calendar" />,
                href: '/me/calendar',
                current:
                  pathname === '/me/calendar' ||
                  pathname.startsWith('/me/calendar/'),
              },
            ]
          : []),
        ...((session.workspace.capabilities.includes('manage_organization') ||
          session.workspace.capabilities.includes('write_event')) &&
        session.workspace.operationId
          ? [
              {
                id: 'organization-events',
                label: 'Events',
                icon: <ProductIcon name="calendar" />,
                href: '/events',
                current:
                  pathname === '/events' || pathname.startsWith('/events/'),
              },
            ]
          : []),
        ...(canUseCalendar
          ? [
              {
                id: 'calendar',
                label: 'Workspace calendar',
                icon: <ProductIcon name="calendar" />,
                href: '/calendar',
                current:
                  pathname === '/calendar' || pathname.startsWith('/calendar/'),
              },
            ]
          : []),
        ...(session.workspace.operationId
          ? [
              {
                id: 'school-calendar',
                label: 'School calendar',
                icon: <ProductIcon name="calendar" />,
                href: '/school-calendar',
                current: pathname === '/school-calendar',
              },
            ]
          : []),
        ...(canLearn
          ? [
              {
                id: 'learning',
                label: 'My Learning',
                icon: <ProductIcon name="class" />,
                href: '/learning',
                current:
                  pathname === '/learning' ||
                  pathname.startsWith('/learning/classes/'),
              },
              {
                id: 'classroom-connect',
                label: 'Classroom Connect',
                icon: <ProductIcon name="class" />,
                href: '/learning/classroom-connect',
                current: pathname === '/learning/classroom-connect',
              },
              {
                id: 'learning-assignments',
                label: 'Assignments',
                icon: <ProductIcon name="assessment" />,
                href: '/learning/assignments',
                current: pathname === '/learning/assignments',
              },
              {
                id: 'learning-grades',
                label: 'Released grades',
                icon: <ProductIcon name="evidence" />,
                href: '/learning/grades',
                current: pathname === '/learning/grades',
              },
            ]
          : []),
        ...(canUseFamily
          ? [
              {
                id: 'family',
                label: 'Family',
                icon: <ProductIcon name="people" />,
                href: '/family',
                current: pathname.startsWith('/family'),
              },
            ]
          : []),
        ...(canUseConferences
          ? [
              {
                id: 'conferences',
                label: 'Conferences',
                icon: <ProductIcon name="calendar" />,
                href: '/conferences',
                current: pathname.startsWith('/conferences'),
              },
            ]
          : []),
        ...(session.workspace.organizationId
          ? [
              {
                id: 'discover',
                label: 'Discover',
                icon: <ProductIcon name="search" />,
                href: '/discover',
                current: pathname.startsWith('/discover'),
              },
            ]
          : []),
        ...((canWriteFinance || canManageOrganizations) &&
        session.workspace.organizationId
          ? [
              {
                id: 'funding',
                label: 'Funding',
                icon: <ProductIcon name="overview" />,
                href: `/organizations/${session.workspace.organizationId}/funding`,
                current: pathname.includes('/funding'),
              },
            ]
          : []),
        ...(canRequestServices && session.workspace.organizationId
          ? [
              {
                id: 'professional-services',
                label: 'Professional services',
                icon: <ProductIcon name="overview" />,
                href: `/organizations/${session.workspace.organizationId}/professional-services`,
                current: pathname.includes('/professional-services'),
              },
            ]
          : []),
        ...(canWriteFinance && session.workspace.organizationId
          ? [
              {
                id: 'purchasing',
                label: 'Purchasing and licensing',
                icon: <ProductIcon name="overview" />,
                href: `/organizations/${session.workspace.organizationId}/purchasing`,
                current: pathname.includes('/purchasing'),
              },
            ]
          : []),
        ...(canReadFinance && session.workspace.organizationId
          ? [
              {
                id: 'billing',
                label: 'Billing',
                icon: <ProductIcon name="overview" />,
                href: `/organizations/${session.workspace.organizationId}/billing`,
                current: pathname.includes('/billing'),
              },
            ]
          : []),
        ...(canAdministerAccounts
          ? [
              {
                id: 'platform-accounts',
                label: 'Platform accounts',
                icon: <ProductIcon name="organization" />,
                href: '/platform/accounts',
                current: pathname === '/platform/accounts',
              },
            ]
          : []),
        ...(canManageOrganizations && session.workspace.organizationId
          ? [
              {
                id: 'surveys',
                label: 'Surveys',
                icon: <ProductIcon name="overview" />,
                href: `/organizations/${session.workspace.organizationId}/surveys`,
                current: pathname.includes('/surveys'),
              },
              {
                id: 'campaigns',
                label: 'Campaigns',
                icon: <ProductIcon name="overview" />,
                href: `/organizations/${session.workspace.organizationId}/campaigns`,
                current: pathname.includes('/campaigns'),
              },
              {
                id: 'website-templates',
                label: 'Website templates',
                icon: <ProductIcon name="site" />,
                href: '/website-templates',
                current: pathname === '/website-templates',
              },
            ]
          : []),
        ...(canManageOrganizations || canEstablishOrganizations
          ? [
              {
                id: 'organizations',
                label: 'Organizations',
                icon: <ProductIcon name="organization" />,
                href: '/organizations',
                current: pathname.startsWith('/organizations'),
              },
            ]
          : []),
      ],
    },
    ...(instructional
      ? [
          {
            id: 'instructional',
            label: 'Instructional workspace',
            items: [
              ...(canTeach
                ? [
                    {
                      id: 'teaching',
                      label: 'Teaching Classes',
                      icon: <ProductIcon name="class" />,
                      href: '/teaching',
                      current:
                        pathname === '/teaching' ||
                        pathname.startsWith('/teaching/classes/'),
                    },
                  ]
                : []),
              ...(canScore
                ? [
                    {
                      id: 'teaching-grades',
                      label: 'Gradebook',
                      icon: <ProductIcon name="assessment" />,
                      href: '/teaching/gradebook',
                      current: pathname === '/teaching/gradebook',
                    },
                  ]
                : []),
              {
                id: 'facilitation',
                label: 'Sessions and room duties',
                icon: <ProductIcon name="calendar" />,
                href: '/facilitation',
                current:
                  pathname === '/facilitation' ||
                  pathname.startsWith('/sessions/'),
              },
            ],
          },
        ]
      : []),
    ...(canAdministerPrograms
      ? [
          {
            id: 'programs',
            label: 'Program administration',
            items: [
              {
                id: 'program-overview',
                label: 'Programs',
                icon: <ProductIcon name="overview" />,
                href: '/programs',
                current: pathname.startsWith('/programs'),
              },
              {
                id: 'catalog',
                label: 'Catalog',
                icon: <ProductIcon name="program" />,
                href: '/catalog',
                current: pathname.startsWith('/catalog'),
              },
              {
                id: 'curriculum',
                label: 'Curriculum',
                icon: <ProductIcon name="evidence" />,
                href: '/curriculum',
                current: pathname.startsWith('/curriculum'),
              },
              {
                id: 'deployments',
                label: 'Deployments',
                icon: <ProductIcon name="site" />,
                href: '/deployments',
                current: pathname.startsWith('/deployments'),
              },
              {
                id: 'classes',
                label: 'Classes',
                icon: <ProductIcon name="class" />,
                href: '/classes',
                current:
                  pathname === '/classes' || pathname.startsWith('/classes/'),
              },
              {
                id: 'enrollments',
                label: 'Admissions and capacity',
                icon: <ProductIcon name="people" />,
                href: '/enrollments',
                current: pathname.startsWith('/enrollments'),
              },
              {
                id: 'completion',
                label: 'Completion policy',
                icon: <ProductIcon name="assessment" />,
                href: '/completion',
                current: pathname.startsWith('/completion'),
              },
            ],
          },
        ]
      : []),
    ...(canUseRegistrarRecords || canUseStudentServices
      ? [
          {
            id: 'student-records',
            label: 'Student records',
            items: [
              ...(canUseRegistrarRecords
                ? [
                    {
                      id: 'registrar',
                      label: 'Registrar records',
                      icon: <ProductIcon name="evidence" />,
                      href: '/registrar',
                      current: pathname.startsWith('/registrar'),
                    },
                    {
                      id: 'attendance',
                      label: 'Official attendance',
                      icon: <ProductIcon name="calendar" />,
                      href: '/attendance',
                      current: pathname.startsWith('/attendance'),
                    },
                  ]
                : []),
              ...(canUseStudentServices
                ? [
                    {
                      id: 'student-services',
                      label: 'Restricted services',
                      icon: <ProductIcon name="people" />,
                      href: '/student-services',
                      current: pathname.startsWith('/student-services'),
                    },
                  ]
                : []),
            ],
          },
        ]
      : []),
  ];
}
