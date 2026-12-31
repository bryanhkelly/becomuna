import { matchRoutes } from 'react-router-dom';

export type ActivityRoutePolicy =
  'personal' | 'workspace' | 'restricted' | 'public' | 'redirect' | 'system';

interface RouteActivityDefinition {
  readonly policy: ActivityRoutePolicy;
  readonly pageId: string;
}

/** Explicit classification of the canonical router, including non-product
 * surfaces. Restricted routes share a generic identity; they must not expose
 * educational, safety, financial, or communication details in product events.
 * A classification is NOT permission to collect or persist a visit: only
 * personal and workspace pages in the governed registry are collected, in the
 * person's own self context. Public pages need their own contract first. */
export const activityRoutePolicies = {
  '/': {
    policy: 'workspace',
    pageId: 'dashboard',
  },
  '/me/role-invitation': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/intelligence': {
    policy: 'workspace',
    pageId: 'intelligence',
  },
  '/intelligence/:domain': {
    policy: 'workspace',
    pageId: 'intelligence.by-domain',
  },
  '/reports': {
    policy: 'workspace',
    pageId: 'reports',
  },
  '/reports/:reportKey': {
    policy: 'workspace',
    pageId: 'reports.by-report-key',
  },
  '/me/professional-profile': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/me/settings': {
    policy: 'personal',
    pageId: 'me.settings',
  },
  // Section names can disclose sensitive account settings; collapse them
  // to the same authored page identity as the settings landing page.
  '/me/settings/:section': {
    policy: 'personal',
    pageId: 'me.settings',
  },
  // Redirects to /me/settings/activity, which records the page view.
  '/me/activity': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  // Exact settings sections outrank /me/settings/:section and keep the
  // classification they had as standalone pages.
  '/me/settings/activity': {
    policy: 'personal',
    pageId: 'me.activity',
  },
  '/me/settings/purchases': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/me/purchases': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/me/purchases/:invoiceId': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/purchases/:outcome': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/learning': {
    policy: 'workspace',
    pageId: 'learning',
  },
  '/learning/classroom-connect': {
    policy: 'workspace',
    pageId: 'learning.classroom-connect',
  },
  '/learning/assignments': {
    policy: 'workspace',
    pageId: 'learning.assignments',
  },
  '/learning/grades': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/learning/attendance': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/learning/report-cards': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/learning/credentials': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/family/credentials': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/family/report-cards': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/learning/records': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/family/attendance': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/family/records': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/guardian/attendance': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/learning/classes/:classId': {
    policy: 'workspace',
    pageId: 'learning.classes.by-class-id',
  },
  '/family/classes/:classId/study-groups': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/family/classes/:classId/grades': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/teaching': {
    policy: 'workspace',
    pageId: 'teaching',
  },
  '/documents': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/work': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/teaching/gradebook': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/teaching/classes/:classId': {
    policy: 'workspace',
    pageId: 'teaching.classes.by-class-id',
  },
  '/facilitation': {
    policy: 'workspace',
    pageId: 'facilitation',
  },
  '/student': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/student/courses': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/student/assignments': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/student/notifications': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/guardian/students': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/teacher/gradebook': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/calendar': {
    policy: 'workspace',
    pageId: 'calendar',
  },
  '/calendar/new': {
    policy: 'personal',
    pageId: 'me.calendar.events.new',
  },
  '/calendar/appointments/:eventId': {
    policy: 'personal',
    pageId: 'me.calendar.events.by-event-id',
  },
  '/calendar/events/:eventId': {
    policy: 'workspace',
    pageId: 'events.by-event-id',
  },
  '/calendar/:source/:eventId': {
    policy: 'workspace',
    pageId: 'calendar.by-source.by-event-id',
  },
  '/messages': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/notifications': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  // Goes on to the page it is about, which records the page view.
  '/notifications/:notificationId': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/alerts/:alertId': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/classes/:classId/announcements': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/organizations/:organizationId/alerts': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/surveys/:invitationId': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  // Site creation is reachable signed in or not; neither visit is recorded.
  '/site/new': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/site/settings': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  // Privacy, terms and help are readable signed in or not; public pages are
  // not collected without their own contract.
  '/privacy': {
    policy: 'public',
    pageId: 'public.privacy',
  },
  '/terms': {
    policy: 'public',
    pageId: 'public.terms',
  },
  '/help': {
    policy: 'public',
    pageId: 'public.help',
  },
  '/website-templates': {
    policy: 'workspace',
    pageId: 'website-templates',
  },
  '/organizations/:organizationId/operations/:operationId/sites/:siteId/website':
    {
      policy: 'workspace',
      pageId:
        'organizations.by-organization-id.operations.by-operation-id.sites.by-site-id.website',
    },
  '/organizations/:organizationId/go-links': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/organizations/:organizationId/sites/:siteId/settings': {
    policy: 'workspace',
    pageId: 'organizations.by-organization-id.sites.by-site-id.settings',
  },
  // Each section of site settings is the same authored page.
  '/organizations/:organizationId/sites/:siteId/settings/:section': {
    policy: 'workspace',
    pageId: 'organizations.by-organization-id.sites.by-site-id.settings',
  },
  '/organizations/:organizationId/sites/:siteId/launch': {
    policy: 'workspace',
    pageId: 'organizations.by-organization-id.sites.by-site-id.launch',
  },
  '/organizations/:organizationId/operations/:operationId/sites/:siteId/launches/:launchId':
    {
      policy: 'workspace',
      pageId:
        'organizations.by-organization-id.sites.by-site-id.launches.by-launch-id',
    },
  // The guided studio is part of the launch page's identity.
  '/organizations/:organizationId/operations/:operationId/sites/:siteId/launches/:launchId/studio':
    {
      policy: 'workspace',
      pageId:
        'organizations.by-organization-id.sites.by-site-id.launches.by-launch-id',
    },
  '/organizations/:organizationId/surveys': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/organizations/:organizationId/campaigns': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/organizations/:organizationId/campaigns/:campaignId': {
    policy: 'workspace',
    pageId: 'organizations.by-organization-id.campaigns.by-campaign-id',
  },
  '/family': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/family/field-trips': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/family/enrichment': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/family/course-changes': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/family/records-transfer': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/family/health': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/family/credential-delivery': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/field-trips': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/enrichment': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/registrar/school-year': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/registrar/course-changes': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/registrar/records-transfer': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/registrar/credential-delivery': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/registrar/health-review': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/registrar/diplomas': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/learning/course-changes': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/learning/school': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/learning/field-trips': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/registrar/inquiries': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/site-day': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  // An account starts here, signed in or not; the visit is not recorded.
  '/start': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/start/family': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/start/student': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/start/staff': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/people': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/conferences': {
    policy: 'workspace',
    pageId: 'conferences',
  },
  '/discover': {
    policy: 'workspace',
    pageId: 'discover',
  },
  '/discover/:deploymentId': {
    policy: 'workspace',
    pageId: 'discover.by-deployment-id',
  },
  '/register/:classId': {
    policy: 'workspace',
    pageId: 'register.by-class-id',
  },
  '/sessions/:occurrenceId': {
    policy: 'workspace',
    pageId: 'sessions.by-occurrence-id',
  },
  '/assessment-scoring/:scoringAssignmentId': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/programs': {
    policy: 'workspace',
    pageId: 'programs',
  },
  '/programs/:programId': {
    policy: 'workspace',
    pageId: 'programs',
  },
  // Program Studio is part of the programs page's identity.
  '/programs/new': {
    policy: 'workspace',
    pageId: 'programs',
  },
  '/programs/:programId/studio': {
    policy: 'workspace',
    pageId: 'programs',
  },
  // The Programs overview at the design reference's address.
  '/programs/overview': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  // Marketplace pages carry prices and licensing terms.
  '/marketplace': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/marketplace/:listingId': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/catalog': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/catalog/organizations/:organizationId/offering-versions/:offeringVersionId/prices':
    {
      policy: 'restricted',
      pageId: 'restricted.surface',
    },
  '/curriculum': {
    policy: 'workspace',
    pageId: 'curriculum',
  },
  '/curriculum/new': {
    policy: 'workspace',
    pageId: 'curriculum',
  },
  '/curriculum/:courseId': {
    policy: 'workspace',
    pageId: 'curriculum',
  },
  '/deployments': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/deployments/:deploymentId': {
    policy: 'workspace',
    pageId: 'deployments.by-deployment-id',
  },
  '/deployments/:deploymentId/credentials': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/classes': {
    policy: 'workspace',
    pageId: 'classes',
  },
  '/classes/:classId': {
    policy: 'workspace',
    pageId: 'classes.by-class-id',
  },
  '/classes/:classId/credentials': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/class/:classId': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/enrollments': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/registrar': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/learning-hours': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/attendance': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/learning/support': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/family/support': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/teaching/classes/:classId/support/:personId': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/sessions/:occurrenceId/support/:personId': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/student/support': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/guardian/health': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/student-services': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/student-services/support': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/student-services/safeguarding': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/student-services/safeguarding/:caseId/:personId': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/completion': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/organizations': {
    policy: 'workspace',
    pageId: 'organizations',
  },
  '/platform/accounts': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  // What a person asks is theirs alone.
  '/ask': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/platform/ask': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/platform/launch-approvals': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/organizations/:organizationId/professional-services': {
    policy: 'workspace',
    pageId: 'organizations.by-organization-id.professional-services',
  },
  '/organizations/:organizationId/funding': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/organizations/:organizationId/purchasing': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/organizations/:organizationId/billing': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/organizations/:organizationId/online-sales': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  // Redirect only; the query carries an organization id.
  '/finance/payout-return': {
    policy: 'system',
    pageId: 'system.surface',
  },
  '/organizations/:organizationId/billing/:invoiceId': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/organizations/:organizationId': {
    policy: 'workspace',
    pageId: 'organizations.by-organization-id',
  },
  '/organizations/:organizationId/people': {
    policy: 'workspace',
    pageId: 'organizations.by-organization-id.people',
  },
  // A person record carries learning, guardianship and account details.
  '/organizations/:organizationId/people/:personId': {
    policy: 'restricted',
    pageId: 'restricted.surface',
  },
  '/organizations/:organizationId/relationships': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/organizations/:organizationId/classification': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  '/organizations/:organizationId/settings': {
    policy: 'redirect',
    pageId: 'redirect.surface',
  },
  // Resolves a claimed organization and site name, then opens the page.
  '/o/:organizationSlug/:siteSlug/*': {
    policy: 'system',
    pageId: 'system.surface',
  },
  '*': {
    policy: 'system',
    pageId: 'system.surface',
  },
  '/go/:code': {
    policy: 'public',
    pageId: 'public.go-link',
  },
  '/verify/:code': {
    policy: 'public',
    pageId: 'public.credential',
  },
  '/public/programs': {
    policy: 'public',
    pageId: 'public.programs',
  },
  '/public/programs/:programId': {
    policy: 'public',
    pageId: 'public.program',
  },
  '/public/websites/:hostname': {
    policy: 'public',
    pageId: 'public.website',
  },
  '/public/websites/:hostname/events/:eventId': {
    policy: 'public',
    pageId: 'public.website.event',
  },
  '/classroom/display/:runId': {
    policy: 'system',
    pageId: 'system.surface',
  },
  // The path carries a notification unsubscribe token; never collected.
  '/unsubscribe/notifications/:token': {
    policy: 'system',
    pageId: 'system.surface',
  },
  // These paths carry an outside guest's invitation token; never collected.
  '/event-invitations/:token': {
    policy: 'system',
    pageId: 'system.surface',
  },
  // The path carries the token of an emailed invitation to a program.
  '/program-invitations/:token': {
    policy: 'system',
    pageId: 'system.surface',
  },
  // The path carries the token of someone asked for a reference.
  '/application-references/:token': {
    policy: 'system',
    pageId: 'system.surface',
  },
  '/unsubscribe/invitations/:token': {
    policy: 'system',
    pageId: 'system.surface',
  },
  '/unsubscribe/programs/:token': {
    policy: 'system',
    pageId: 'system.surface',
  },
  // The path carries a campaign unsubscribe token; never collected.
  '/unsubscribe/:token': {
    policy: 'system',
    pageId: 'system.surface',
  },
  '/auth/callback': {
    policy: 'system',
    pageId: 'system.surface',
  },
} as const satisfies Record<string, RouteActivityDefinition>;

export type ActivityRoutePattern = keyof typeof activityRoutePolicies;

const routes = Object.entries(activityRoutePolicies).map(
  ([path, activity]) => ({
    path,
    activity,
  }),
);

/** Match authored route patterns, never send concrete URLs or parameters. */
export function resolveActivityRoute(pathname: string) {
  const matches = matchRoutes(routes, pathname);
  return matches?.at(-1)?.route.activity;
}

/** The authored pattern a pathname opens, such as `/classes/:classId`. */
export function matchRoutePattern(pathname: string): string | undefined {
  return matchRoutes(routes, pathname)?.at(-1)?.route.path;
}
