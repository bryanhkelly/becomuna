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
  | { kind: 'session'; occurrenceId: string }
  | { kind: 'deployment'; deploymentId: string }
  | { kind: 'program'; programId: string }
  | { kind: 'offering'; deploymentId: string }
  | { kind: 'event'; eventId: string }
  | { kind: 'personal-event'; eventId: string }
  | { kind: 'alert'; alertId: string }
  | { kind: 'campaign'; organizationId: string; campaignId: string }
  | { kind: 'invoice'; organizationId: string; invoiceId: string }
  | { kind: 'purchase'; invoiceId: string };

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
  session: 'Session',
  deployment: 'Site program',
  program: 'Program',
  offering: 'Offering',
  event: 'Event',
  'personal-event': 'Event',
  alert: 'Alert',
  campaign: 'Campaign',
  invoice: 'Invoice',
  purchase: 'Receipt',
};

const segment = encodeURIComponent;

function withTab(path: string, tab: string | undefined) {
  return tab ? `${path}?view=${segment(tab)}` : path;
}

function classPath(classId: string, view: ClassView = { as: 'record' }) {
  const id = segment(classId);
  switch (view.as) {
    case 'record':
      return `/classes/${id}`;
    case 'learner':
      return withTab(`/learning/classes/${id}`, view.tab);
    case 'teaching':
      return withTab(`/teaching/classes/${id}`, view.tab);
    case 'family-grades':
      return `/family/classes/${id}/grades${view.learnerId ? `?learnerId=${segment(view.learnerId)}` : ''}`;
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
      return `/organizations/${segment(ref.organizationId)}`;
    case 'site':
      return `/organizations/${segment(ref.organizationId)}/sites/${segment(ref.siteId)}/settings`;
    case 'person':
      return `/organizations/${segment(ref.organizationId)}/people/${segment(ref.personId)}`;
    case 'program-enrollment':
      return `/organizations/${segment(ref.organizationId)}/people/${segment(ref.personId)}?section=learning&enrollment=${segment(ref.enrollmentId)}`;
    case 'class':
      return classPath(ref.classId, ref.view);
    case 'session':
      return `/sessions/${segment(ref.occurrenceId)}`;
    case 'deployment':
      return `/deployments/${segment(ref.deploymentId)}`;
    case 'program':
      return `/programs/${segment(ref.programId)}`;
    case 'offering':
      return `/discover/${segment(ref.deploymentId)}`;
    case 'event':
      return `/calendar/events/${segment(ref.eventId)}`;
    case 'personal-event':
      return `/calendar/appointments/${segment(ref.eventId)}`;
    case 'alert':
      return `/alerts/${segment(ref.alertId)}`;
    case 'campaign':
      return `/organizations/${segment(ref.organizationId)}/campaigns/${segment(ref.campaignId)}`;
    case 'invoice':
      return `/organizations/${segment(ref.organizationId)}/billing/${segment(ref.invoiceId)}`;
    case 'purchase':
      return `/me/purchases/${segment(ref.invoiceId)}`;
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
