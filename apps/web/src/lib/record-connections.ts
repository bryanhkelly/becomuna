import type { paths } from '@becomuna/sdk';
import {
  destinationDefinitions,
  navigationContext,
} from '../navigation-model.js';
import { unwrap } from './api.js';
import { codeLabel } from './format.js';
import { curriculumPath } from './organization-curriculum.js';
import { useSdkQuery } from './query.js';
import { recordPath, type RecordLink } from './record-routes.js';
import { requestStatus } from './request-status.js';
import type { SessionData } from './session.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/**
 * What a record is connected to and what happened to it. The server lists only
 * records this person may open; the places below follow the same rules as the
 * menu.
 */
type RelatedRead = paths['/api/v1/me/records/{kind}/{recordId}/related']['get'];
type HistoryRead = paths['/api/v1/me/records/{kind}/{recordId}/history']['get'];
export type ConnectedKind = RelatedRead['parameters']['path']['kind'];
export type RelatedRecord =
  RelatedRead['responses'][200]['content']['application/json']['items'][number];
export type HistoryStep =
  HistoryRead['responses'][200]['content']['application/json']['items'][number];

export function useRelatedRecords(kind: ConnectedKind, recordId: string) {
  const { client, headers, scopeKey, session } = useScopedSdk();
  const organizationId = session?.workspace.organizationId ?? '';
  return useSdkQuery(
    `${scopeKey}:related-records:${organizationId}:${kind}:${recordId}`,
    async (signal) => {
      if (!organizationId || !recordId) return { items: [] };
      return unwrap(
        await client.GET('/api/v1/me/records/{kind}/{recordId}/related', {
          headers,
          signal,
          params: { path: { kind, recordId }, query: { organizationId } },
        }),
      );
    },
  );
}

/** `own` reads the steps of one's own application, outside any organization. */
export function useRecordHistory(
  kind: ConnectedKind,
  recordId: string,
  own = false,
) {
  const { client, headers, scopeKey, session } = useScopedSdk();
  const organizationId = own ? '' : (session?.workspace.organizationId ?? '');
  return useSdkQuery(
    `${scopeKey}:record-history:${organizationId}:${kind}:${recordId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/records/{kind}/{recordId}/history', {
          headers,
          signal,
          params: {
            path: { kind, recordId },
            query: organizationId ? { organizationId } : {},
          },
        }),
      ),
  );
}

/** Whether the menu would offer this destination to the person. */
function offers(id: string, session: SessionData) {
  return (
    destinationDefinitions
      .find((item) => item.id === id)
      ?.visible(navigationContext(session)) === true
  );
}

const groupLabels: Record<RelatedRecord['kind'], [one: string, many: string]> =
  {
    program: ['Program', 'Programs'],
    deployment: ['Site program', 'Site programs'],
    class: ['Class', 'Classes'],
    site: ['Site', 'Sites'],
    curriculum: ['Curriculum', 'Curriculum'],
    person: ['Person', 'People'],
  };

/** The order they are shown in, from what a record belongs to down to people. */
const groupOrder = [
  'program',
  'deployment',
  'site',
  'curriculum',
  'class',
  'person',
] as const satisfies readonly RelatedRecord['kind'][];

function relatedPath(item: RelatedRecord, organizationId: string) {
  switch (item.kind) {
    case 'program':
      return recordPath({ kind: 'program', programId: item.id });
    case 'deployment':
      return recordPath({ kind: 'deployment', deploymentId: item.id });
    case 'class':
      return recordPath({ kind: 'class', classId: item.id });
    case 'site':
      return recordPath({ kind: 'site', organizationId, siteId: item.id });
    case 'curriculum':
      return curriculumPath(item.id);
    case 'person':
      return recordPath({ kind: 'person', organizationId, personId: item.id });
  }
}

export interface RelatedGroup {
  kind: RelatedRecord['kind'];
  label: string;
  links: RecordLink[];
  /** How many more there are than are named. */
  more: number;
}

/** Related records by kind, without those whose page the menu keeps closed. */
export function relatedGroups(
  subject: ConnectedKind,
  items: readonly RelatedRecord[],
  session: SessionData,
): RelatedGroup[] {
  const { organizationId } = session.workspace;
  if (!organizationId) return [];
  return groupOrder.flatMap((kind) => {
    const found = items.filter((item) => item.kind === kind);
    const first = found[0];
    if (
      !first ||
      (kind === 'program' && !offers('program-overview', session)) ||
      (kind === 'curriculum' && !offers('curriculum', session))
    )
      return [];
    const [one, many] =
      kind === 'person'
        ? subject === 'application'
          ? ['Applicant', 'Applicants']
          : ['Teacher', 'Teachers']
        : groupLabels[kind];
    return [
      {
        kind,
        label: first.total === 1 ? one : many,
        links: found.map((item) => ({
          href: relatedPath(item, organizationId),
          label: item.title,
        })),
        more: Math.max(0, first.total - found.length),
      },
    ];
  });
}

/** The lists that hold more about a record, already narrowed to it. */
export function relatedPlaces(
  kind: ConnectedKind,
  recordId: string,
  session: SessionData,
): RecordLink[] {
  const id = encodeURIComponent(recordId);
  const { organizationId } = session.workspace;
  const places: (RecordLink & { from: string })[] = [];
  if (kind === 'deployment')
    places.push(
      { from: 'classes', href: `/classes?deployment=${id}`, label: 'Classes' },
      {
        from: 'enrollments',
        href: `/enrollments?deploymentId=${id}`,
        label: 'Applications and enrollment',
      },
      {
        from: 'discover',
        href: recordPath({ kind: 'offering', deploymentId: recordId }),
        label: 'What families see',
      },
    );
  if (kind === 'program')
    places.push(
      {
        from: 'enrollments',
        href: '/enrollments',
        label: 'Applications and enrollment',
      },
      ...(organizationId
        ? [
            {
              from: 'billing',
              href:
                recordPath({ kind: 'organization', organizationId }) +
                '?section=finance',
              label: 'Invoices',
            },
          ]
        : []),
    );
  if (kind === 'curriculum')
    places.push(
      { from: 'program-overview', href: '/programs', label: 'Programs' },
      { from: 'marketplace', href: '/marketplace', label: 'Marketplace' },
    );
  if (kind === 'organization')
    places.push(
      {
        from: 'program-overview',
        href: '/programs',
        label: 'Programs',
      },
      { from: 'curriculum', href: '/curriculum', label: 'Curriculum' },
      {
        from: 'enrollments',
        href: '/enrollments',
        label: 'Applications and enrollment',
      },
      { from: 'calendar', href: '/calendar', label: 'Calendar' },
    );
  return places
    .filter((place) => offers(place.from, session))
    .map(({ href, label }) => ({ href, label }));
}

/** The parts of a program's settings a change can be about. */
const programParts: Record<string, string> = {
  audience: 'who it is for',
  outcomes: 'outcomes',
  rules: 'rules',
  admission: 'admission',
  pricing: 'prices',
  page: 'public page',
  calendar: 'calendar',
  registration: 'registration',
};

type Subject = string | null;
const named = (text: string) => (subject: Subject) =>
  subject ? `${text}: ${subject}` : text;
const version = (text: string) => (subject: Subject) =>
  subject ? `Version ${subject} ${text}` : `A version was ${text}`;
const status = (subject: Subject) =>
  `Status changed to ${codeLabel(subject ?? 'unknown').toLowerCase()}`;

const stepTitles: Record<HistoryStep['event'], (subject: Subject) => string> = {
  'application.submitted': () => 'Application submitted',
  'application.information_requested': () => 'More information asked for',
  'application.information_received': () => 'Information received',
  'application.note_recorded': () => 'Note added',
  'application.decided': (subject) =>
    `Decision: ${requestStatus(subject).label}`,
  'application.reference_requested': () => 'Reference asked for',
  'application.reference_reminded': () => 'Reference reminder sent',
  'application.reference_withdrawn': () => 'Reference request cancelled',
  'program.created': () => 'Program created',
  'program.published': version('published'),
  'program.offering_added': named('Offering added'),
  'program.placed': named('Offered as'),
  'program.changed': (subject) =>
    `Changed: ${programParts[subject ?? ''] ?? 'settings'}`,
  'program.page_shown': () => 'Public page turned on',
  'program.page_hidden': () => 'Public page turned off',
  'program.review_confirmed': () => 'Program review confirmed',
  'deployment.created': () => 'Site program created',
  'deployment.class_added': named('Class added'),
  'deployment.application_changed': () => 'Application questions changed',
  'deployment.application_dates_set': () => 'Application dates set',
  'class.created': () => 'Class created',
  'class.curriculum_chosen': named('Curriculum chosen'),
  'class.staff_added': named('Joined the class staff'),
  'class.staff_ended': named('Left the class staff'),
  'class.registration_opened': () => 'Registration opened',
  'class.registration_closed': () => 'Registration closed',
  'class.placed_after_closing': () =>
    'Learner placed after registration closed',
  'class.age_policy_changed': () => 'Age and departure rules changed',
  'class.credits_set': () => 'Credits set',
  'curriculum.version_created': version('created'),
  'curriculum.approved': version('approved'),
  'curriculum.declined': version('declined'),
  'curriculum.approval_withdrawn': (subject) =>
    `Approval withdrawn${subject ? ` for version ${subject}` : ''}`,
  'curriculum.published': version('published'),
  'curriculum.withdrawn': version('withdrawn'),
  'site.created': () => 'Site created',
  'site.status_changed': status,
  'site.launch_requested': () => 'Launch approval requested',
  'site.launch_approved': () => 'Launch approved',
  'site.launch_declined': () => 'Launch approval declined',
  'site.launch_withdrawn': () => 'Launch approval withdrawn',
  'site.website_published': () => 'Website published',
  'site.website_taken_down': () => 'Website taken down',
  'site.details_changed': () => 'Site details changed',
  'site.document_recorded': named('Document added'),
  'site.document_updated': named('Document updated'),
  'site.document_archived': named('Document archived'),
  'organization.created': () => 'Organization created',
  'organization.status_changed': status,
  'organization.site_added': named('Site added'),
  'organization.logo_changed': () => 'Logo changed',
  'organization.structure_changed': () => 'Setup answers changed',
  'organization.sign_in_rules_changed': () => 'Sign-in rules changed',
  'organization.settings_changed': () => 'Settings changed',
};

/** What happened, in words. */
export function historyTitle(step: Pick<HistoryStep, 'event' | 'subject'>) {
  return stepTitles[step.event](step.subject);
}
