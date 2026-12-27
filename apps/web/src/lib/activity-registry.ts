/**
 * Activity the browser may report in the person's own self context, with the
 * label My Activity shows: personal pages with their actions, and workspace
 * page views. It must equal the API allowlist and the database identifier
 * registry (forwards 0128 and 0143, less those 0145 retired), and every
 * action must be tagged by exactly the control it names with
 * `data-activity-action`; tests/activity-registry.test.ts checks all three. Add an entry in all of them, never only here.
 */
export const personalActivityActions = {
  'me.activity': {
    'me.activity.previous': 'Viewed the previous page of class history',
    'me.activity.next': 'Viewed the next page of class history',
    'me.activity.refresh': 'Refreshed recorded activity',
    'me.activity.export': 'Downloaded recorded activity',
    'me.activity.clear': 'Asked to clear recorded activity',
  },
  'me.settings': {
    'me.settings.sessions.show-activity': 'Reviewed activity for a sign-in',
  },
  'me.calendar.events.new': {},
  'me.calendar.events.by-event-id': {},
  dashboard: {},
  intelligence: {},
  'intelligence.by-domain': {},
  reports: {},
  'reports.by-report-key': {},
  'events.by-event-id': {},
  learning: {},
  'learning.classroom-connect': {},
  'learning.assignments': {},
  'learning.classes.by-class-id': {},
  teaching: {},
  'teaching.classes.by-class-id': {},
  facilitation: {},
  calendar: {},
  'calendar.by-source.by-event-id': {},
  'website-templates': {},
  'organizations.by-organization-id.operations.by-operation-id.sites.by-site-id.website':
    {},
  'organizations.by-organization-id.sites.by-site-id.settings': {},
  'organizations.by-organization-id.sites.by-site-id.launch': {},
  'organizations.by-organization-id.sites.by-site-id.launches.by-launch-id': {},
  'organizations.by-organization-id.campaigns': {},
  'organizations.by-organization-id.campaigns.by-campaign-id': {},
  conferences: {},
  discover: {},
  'discover.by-deployment-id': {},
  'register.by-class-id': {},
  'sessions.by-occurrence-id': {},
  programs: {},
  catalog: {},
  curriculum: {},
  deployments: {},
  'deployments.by-deployment-id': {},
  classes: {},
  'classes.by-class-id': {},
  completion: {},
  organizations: {},
  'organizations.by-organization-id.professional-services': {},
  'organizations.by-organization-id.funding': {},
  'organizations.by-organization-id.purchasing': {},
  'organizations.by-organization-id': {},
  'organizations.by-organization-id.people': {},
  'organizations.by-organization-id.relationships': {},
  'organizations.by-organization-id.classification': {},
  'organizations.by-organization-id.settings': {},
  'organizations.by-organization-id.go-links': {},
} as const satisfies Record<string, Record<string, string>>;

/**
 * Pages whose address now opens another page. The database keeps their
 * identifiers and people keep them in their history, so they keep a label;
 * no route records them again.
 */
export const retiredActivityPages = [
  'catalog',
  'completion',
  'deployments',
  'organizations.by-organization-id.purchasing',
  'organizations.by-organization-id.campaigns',
  'organizations.by-organization-id.funding',
  'organizations.by-organization-id.relationships',
  'organizations.by-organization-id.classification',
  'organizations.by-organization-id.settings',
  'organizations.by-organization-id.go-links',
] as const satisfies readonly (keyof typeof personalActivityActions)[];

export type PersonalActivityPage = keyof typeof personalActivityActions;

export const personalActivityPageLabels: Record<PersonalActivityPage, string> =
  {
    'me.activity': 'Opened My Activity',
    'me.settings': 'Opened Settings',
    'me.calendar.events.new': 'Opened a new appointment',
    'me.calendar.events.by-event-id': 'Opened an appointment',
    dashboard: 'Opened Home',
    intelligence: 'Opened Intelligence',
    'intelligence.by-domain': 'Opened an intelligence area',
    reports: 'Opened Reports',
    'reports.by-report-key': 'Opened a report',
    'events.by-event-id': 'Opened an event',
    learning: 'Opened Learning',
    'learning.classroom-connect': 'Opened Classroom Connect',
    'learning.assignments': 'Opened assignments',
    'learning.classes.by-class-id': 'Opened a class',
    teaching: 'Opened Teaching',
    'teaching.classes.by-class-id': 'Opened a class you teach',
    facilitation: 'Opened Facilitation',
    calendar: 'Opened the calendar',
    'calendar.by-source.by-event-id': 'Opened a calendar entry',
    'website-templates': 'Opened website templates',
    'organizations.by-organization-id.operations.by-operation-id.sites.by-site-id.website':
      'Opened a site website',
    'organizations.by-organization-id.sites.by-site-id.settings':
      'Opened site settings',
    'organizations.by-organization-id.sites.by-site-id.launch':
      'Opened a site launch',
    'organizations.by-organization-id.sites.by-site-id.launches.by-launch-id':
      'Opened a launch',
    'organizations.by-organization-id.campaigns': 'Opened campaigns',
    'organizations.by-organization-id.campaigns.by-campaign-id':
      'Opened a campaign',
    conferences: 'Opened Conferences',
    discover: 'Opened Discover',
    'discover.by-deployment-id': 'Opened a Discover listing',
    'register.by-class-id': 'Opened a class registration',
    'sessions.by-occurrence-id': 'Opened a class session',
    programs: 'Opened Programs',
    catalog: 'Opened the catalog',
    curriculum: 'Opened Curriculum',
    deployments: 'Opened deployments',
    'deployments.by-deployment-id': 'Opened a deployment',
    classes: 'Opened Classes',
    'classes.by-class-id': 'Opened a class',
    completion: 'Opened Completion',
    organizations: 'Opened Organizations',
    'organizations.by-organization-id.professional-services':
      'Opened professional services',
    'organizations.by-organization-id.funding': 'Opened funding',
    'organizations.by-organization-id.purchasing': 'Opened purchasing',
    'organizations.by-organization-id': 'Opened an organization',
    'organizations.by-organization-id.people': 'Opened people',
    'organizations.by-organization-id.relationships': 'Opened relationships',
    'organizations.by-organization-id.classification': 'Opened classification',
    'organizations.by-organization-id.settings': 'Opened organization settings',
    'organizations.by-organization-id.go-links': 'Opened Go Links',
  };

/** True when the action is registered on that page. */
export function isRegisteredPersonalAction(
  pageId: string,
  actionId: string,
): boolean {
  const actions: Record<string, string> | undefined =
    personalActivityActions[pageId as PersonalActivityPage];
  return actions !== undefined && actionId in actions;
}

/** Label for a registered action, wherever it was recorded. */
export function personalActionLabel(actionId: string): string | undefined {
  for (const actions of Object.values(personalActivityActions)) {
    const label = (actions as Record<string, string>)[actionId];
    if (label) return label;
  }
  return undefined;
}
