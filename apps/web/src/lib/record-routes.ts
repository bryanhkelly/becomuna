import type { ActivityRoutePattern } from './activity-route-policy.js';

/**
 * One address per kind of record. Every link that opens a record builds its
 * address here, so a record has one URL wherever it is named and a kind with
 * no record page is listed once instead of being decided page by page.
 *
 * A class has one record address, `/classes/:classId`, which shows the view
 * the workspace may use. The learner, teaching and family class views keep
 * their own addresses for links that mean that view specifically.
 */
export type RecordRef =
  | { kind: 'organization'; organizationId: string }
  | { kind: 'site'; organizationId: string; siteId: string }
  | { kind: 'person'; organizationId: string; personId: string }
  | {
      kind: 'program-enrollment';
      organizationId: string;
      personId: string;
      enrollmentId: string;
    }
  | { kind: 'class'; classId: string; view?: ClassView }
  // The learner's own view, or with `as: 'teaching'` the teacher's.
  | {
      kind: 'assignment';
      classId: string;
      assignmentId: string;
      as?: 'teaching';
    }
  // One quiz or test, on the learner's own class page.
  | { kind: 'assessment'; classId: string; administrationId: string }
  | { kind: 'session'; occurrenceId: string }
  | { kind: 'conference'; conferenceId: string }
  // Calendars and clash notices know a conference by when it happens.
  | { kind: 'conference-at'; startsAt: string; seriesId?: string }
  | { kind: 'deployment'; deploymentId: string }
  | { kind: 'program'; programId: string }
  | { kind: 'offering'; deploymentId: string }
  | { kind: 'application'; applicationId: string }
  | { kind: 'own-application'; deploymentId: string; personId: string }
  | { kind: 'conversation'; threadId: string }
  | { kind: 'credential'; credentialId: string }
  | { kind: 'child-credential'; credentialId: string; learnerId: string }
  | { kind: 'event'; eventId: string }
  | { kind: 'personal-event'; eventId: string }
  | { kind: 'alert'; alertId: string }
  | { kind: 'campaign'; organizationId: string; campaignId: string }
  | { kind: 'invoice'; organizationId: string; invoiceId: string }
  | { kind: 'purchase'; invoiceId: string }
  | { kind: 'class-activity'; classId: string; activityId: string }
  // Lists that hold records without a page of their own.
  | { kind: 'own-records' }
  | { kind: 'child-records'; learnerId: string }
  | { kind: 'purchased-files' }
  | { kind: 'site-documents'; organizationId: string; siteId: string }
  | {
      kind: 'launch';
      organizationId: string;
      operationId: string;
      siteId: string;
      launchId: string;
    };

export type RecordKind = RecordRef['kind'];

/**
 * - `record`: the role-resolved class page (the default).
 * - `learner`, `teaching`: that workspace's view of the class, with an optional
 *   tab such as `curriculum`, `assignments`, `schedule` or `grades`.
 * - `family-grades`: a guardian's released grades for the class.
 */
export type ClassView =
  | { as: 'record' }
  | { as: 'learner'; tab?: string }
  | { as: 'teaching'; tab?: string }
  | { as: 'family-grades'; learnerId?: string };

/** Kinds the product names but has no record page for; they stay text. */
export const unroutedRecordKinds = ['operation', 'network'] as const;
export type UnroutedRecordKind = (typeof unroutedRecordKinds)[number];

const recordLabels: Record<RecordKind, string> = {
  organization: 'Organization',
  site: 'Site',
  person: 'Person record',
  'program-enrollment': 'Requirements and history',
  class: 'Class',
  assignment: 'Assignment',
  assessment: 'Assessment',
  application: 'Application',
  session: 'Session',
  conference: 'Conference',
  'conference-at': 'Conference',
  deployment: 'Site program',
  program: 'Program',
  offering: 'Offering',
  'own-application': 'Application',
  conversation: 'Conversation',
  credential: 'Certificate or badge',
  'child-credential': 'Certificate or badge',
  event: 'Event',
  'personal-event': 'Event',
  alert: 'Alert',
  campaign: 'Campaign',
  invoice: 'Invoice',
  purchase: 'Receipt',
  'class-activity': 'Class activity',
  'own-records': 'Academic records',
  'child-records': 'Academic records',
  'purchased-files': 'Purchased files',
  'site-documents': 'Site documents',
  launch: 'Launch',
};

const segment = encodeURIComponent;

/** Build only classified canonical routes, with their named params checked by
 * TypeScript and encoded once. Route classification is never authorization. */
type RouteParam<P extends string> =
  P extends `${string}:${infer Name}/${infer Tail}`
    ? Name | RouteParam<Tail>
    : P extends `${string}:${infer Name}`
      ? Name
      : never;

function classifiedPath<P extends ActivityRoutePattern>(
  path: P,
  parameters: Record<RouteParam<NoInfer<P>>, string>,
): string {
  return path.replace(
    /:([a-zA-Z][a-zA-Z0-9]*)/g,
    (_match, name: RouteParam<P>) => segment(parameters[name]),
  );
}

function withTab(path: string, tab: string | undefined) {
  return tab ? `${path}?view=${segment(tab)}` : path;
}

function classPath(classId: string, view: ClassView = { as: 'record' }) {
  switch (view.as) {
    case 'record':
      return classifiedPath('/classes/:classId', { classId });
    case 'learner':
      return withTab(
        classifiedPath('/learning/classes/:classId', { classId }),
        view.tab,
      );
    case 'teaching':
      return withTab(
        classifiedPath('/teaching/classes/:classId', { classId }),
        view.tab,
      );
    case 'family-grades':
      return (
        classifiedPath('/family/classes/:classId/grades', { classId }) +
        (view.learnerId ? `?learnerId=${segment(view.learnerId)}` : '')
      );
  }
}

/** The single address of a record. */
export function recordPath(
  ref: Extract<RecordRef, { kind: 'offering' }>,
): `/discover/${string}`;
export function recordPath(ref: RecordRef): string;
export function recordPath(ref: RecordRef): string {
  switch (ref.kind) {
    case 'organization':
      return classifiedPath('/organizations/:organizationId', {
        organizationId: ref.organizationId,
      });
    case 'site':
      return classifiedPath(
        '/organizations/:organizationId/sites/:siteId/settings',
        { organizationId: ref.organizationId, siteId: ref.siteId },
      );
    case 'person':
      return classifiedPath('/organizations/:organizationId/people/:personId', {
        organizationId: ref.organizationId,
        personId: ref.personId,
      });
    case 'program-enrollment':
      return (
        classifiedPath('/organizations/:organizationId/people/:personId', {
          organizationId: ref.organizationId,
          personId: ref.personId,
        }) + `?section=learning&enrollment=${segment(ref.enrollmentId)}`
      );
    case 'class':
      return classPath(ref.classId, ref.view);
    case 'assignment':
      return (
        classPath(ref.classId, {
          as: ref.as ?? 'learner',
          tab: 'assignments',
        }) + `&assignment=${segment(ref.assignmentId)}`
      );
    case 'assessment':
      return (
        classPath(ref.classId, { as: 'learner', tab: 'assessment' }) +
        `&administration=${segment(ref.administrationId)}`
      );
    case 'conference':
      return (
        classifiedPath('/conferences', {}) +
        `?conference=${segment(ref.conferenceId)}`
      );
    case 'conference-at':
      return (
        classifiedPath('/conferences', {}) +
        `?at=${segment(ref.startsAt)}` +
        (ref.seriesId ? `&series=${segment(ref.seriesId)}` : '')
      );
    case 'session':
      return classifiedPath('/sessions/:occurrenceId', {
        occurrenceId: ref.occurrenceId,
      });
    case 'deployment':
      return classifiedPath('/deployments/:deploymentId', {
        deploymentId: ref.deploymentId,
      });
    case 'program':
      return classifiedPath('/programs/:programId', {
        programId: ref.programId,
      });
    case 'offering':
      return classifiedPath('/discover/:deploymentId', {
        deploymentId: ref.deploymentId,
      });
    case 'application':
      return (
        classifiedPath('/enrollments', {}) +
        `?application=${segment(ref.applicationId)}`
      );
    // Its opportunity, opened for that applicant.
    case 'own-application':
      return (
        classifiedPath('/discover/:deploymentId', {
          deploymentId: ref.deploymentId,
        }) + `?personId=${segment(ref.personId)}`
      );
    case 'conversation':
      return (
        classifiedPath('/messages', {}) + `?thread=${segment(ref.threadId)}`
      );
    case 'credential':
      return (
        classifiedPath('/learning/credentials', {}) +
        `?credential=${segment(ref.credentialId)}`
      );
    case 'child-credential':
      return (
        classifiedPath('/family', {}) +
        `?learnerId=${segment(ref.learnerId)}&section=credentials` +
        `&credential=${segment(ref.credentialId)}`
      );
    case 'event':
      return classifiedPath('/calendar/events/:eventId', {
        eventId: ref.eventId,
      });
    case 'personal-event':
      return classifiedPath('/calendar/appointments/:eventId', {
        eventId: ref.eventId,
      });
    case 'alert':
      return classifiedPath('/alerts/:alertId', { alertId: ref.alertId });
    case 'campaign':
      return classifiedPath(
        '/organizations/:organizationId/campaigns/:campaignId',
        { organizationId: ref.organizationId, campaignId: ref.campaignId },
      );
    case 'invoice':
      return classifiedPath(
        '/organizations/:organizationId/billing/:invoiceId',
        { organizationId: ref.organizationId, invoiceId: ref.invoiceId },
      );
    case 'purchase':
      return classifiedPath('/me/purchases/:invoiceId', {
        invoiceId: ref.invoiceId,
      });
    case 'class-activity':
      return (
        classPath(ref.classId, { as: 'learner', tab: 'curriculum' }) +
        `&activity=${segment(ref.activityId)}`
      );
    case 'own-records':
      return classifiedPath('/learning/records', {});
    case 'child-records':
      return (
        classifiedPath('/family', {}) +
        `?learnerId=${segment(ref.learnerId)}&section=transcripts`
      );
    case 'purchased-files':
      return classifiedPath('/me/settings/purchases', {});
    case 'site-documents':
      return classifiedPath(
        '/organizations/:organizationId/sites/:siteId/settings/:section',
        {
          organizationId: ref.organizationId,
          siteId: ref.siteId,
          section: 'documents',
        },
      );
    case 'launch':
      return classifiedPath(
        '/organizations/:organizationId/operations/:operationId/sites/:siteId/launches/:launchId',
        {
          organizationId: ref.organizationId,
          operationId: ref.operationId,
          siteId: ref.siteId,
          launchId: ref.launchId,
        },
      );
  }
}

export type RecordLink = { href: string; label: string };

/** A record's address with its default link name. */
export function recordLink(ref: RecordRef, label?: string): RecordLink {
  return { href: recordPath(ref), label: label ?? recordLabels[ref.kind] };
}

/**
 * The address of a record named by kind and id, as scopes and affiliations
 * name them. Kinds without a record page, and kinds that need more than an
 * id, return null so the caller shows text.
 */
export function scopedRecordPath(input: {
  organizationId: string;
  kind: string;
  id: string;
}): string | null {
  switch (input.kind) {
    case 'organization':
      return recordPath({ kind: 'organization', organizationId: input.id });
    case 'site':
      return recordPath({
        kind: 'site',
        organizationId: input.organizationId,
        siteId: input.id,
      });
    case 'class':
      return recordPath({ kind: 'class', classId: input.id });
    case 'person':
      return recordPath({
        kind: 'person',
        organizationId: input.organizationId,
        personId: input.id,
      });
    default:
      return null;
  }
}
