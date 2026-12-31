import type { WorkspaceSearchGroup } from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { familyPath } from './family.js';
import { recordPath } from './record-routes.js';
import {
  navigationContext,
  type NavigationContext,
} from '../navigation-model.js';
import type { SessionData } from './session.js';
import { siteIsPartOfProgram } from './workspace-reach.js';

export type RecordMatch =
  paths['/api/v1/me/record-search']['get']['responses'][200]['content']['application/json']['items'][number];

const groups = [
  { id: 'children', label: 'My Family', kinds: ['child'] },
  { id: 'people', label: 'People', kinds: ['person', 'contact'] },
  { id: 'classes', label: 'Classes', kinds: ['class'] },
  {
    id: 'assignments',
    label: 'Assignments',
    kinds: ['assignment', 'class_assignment'],
  },
  { id: 'programs', label: 'Programs', kinds: ['program'] },
  { id: 'sites', label: 'Sites', kinds: ['site'] },
  {
    id: 'applications',
    label: 'Applications',
    kinds: ['application', 'my_application'],
  },
  { id: 'events', label: 'Calendar', kinds: ['event', 'personal_event'] },
  { id: 'conversations', label: 'Conversations', kinds: ['conversation'] },
  {
    id: 'credentials',
    label: 'Certificates and badges',
    kinds: ['credential', 'child_credential'],
  },
  { id: 'purchases', label: 'Purchases', kinds: ['purchase'] },
  { id: 'invoices', label: 'Invoices', kinds: ['invoice'] },
] as const satisfies readonly {
  id: string;
  label: string;
  kinds: readonly RecordMatch['kind'][];
}[];

/** Where a match opens; null when it lacks something its address needs. */
export function matchPath(match: RecordMatch): string | null {
  const { id, organizationId, classId, deploymentId, personId } = match;
  switch (match.kind) {
    case 'child':
      return familyPath(id);
    case 'contact':
      return `/people?person=${encodeURIComponent(id)}`;
    case 'class':
      return recordPath({ kind: 'class', classId: id });
    case 'program':
      return recordPath({ kind: 'program', programId: id });
    case 'person':
      return organizationId
        ? recordPath({ kind: 'person', organizationId, personId: id })
        : null;
    case 'site':
      return organizationId
        ? recordPath({ kind: 'site', organizationId, siteId: id })
        : null;
    case 'assignment':
      return classId
        ? recordPath({ kind: 'assignment', classId, assignmentId: id })
        : null;
    case 'class_assignment':
      return classId
        ? recordPath({
            kind: 'assignment',
            classId,
            assignmentId: id,
            as: 'teaching',
          })
        : null;
    case 'application':
      return recordPath({ kind: 'application', applicationId: id });
    case 'my_application':
      return deploymentId && personId
        ? recordPath({ kind: 'own-application', deploymentId, personId })
        : null;
    case 'event':
      return recordPath({ kind: 'event', eventId: id });
    case 'personal_event':
      return recordPath({ kind: 'personal-event', eventId: id });
    case 'conversation':
      return recordPath({ kind: 'conversation', threadId: id });
    case 'credential':
      return recordPath({ kind: 'credential', credentialId: id });
    case 'child_credential':
      return personId
        ? recordPath({
            kind: 'child-credential',
            credentialId: id,
            learnerId: personId,
          })
        : null;
    case 'purchase':
      return recordPath({ kind: 'purchase', invoiceId: id });
    case 'invoice':
      return organizationId
        ? recordPath({ kind: 'invoice', organizationId, invoiceId: id })
        : null;
  }
}

/** Whether the page a match opens on is offered in this workspace. The API
 * decided the person may read the record; some pages also need a workspace. */
function pageOffered(
  { kind, organizationId }: RecordMatch,
  context: NavigationContext,
  partOfProgram: boolean,
): boolean {
  switch (kind) {
    case 'assignment':
    case 'credential':
      return context.experience('learner');
    case 'child_credential':
      return context.experience('family');
    case 'class_assignment':
      return context.experience('instructional');
    case 'application':
      return (
        Boolean(context.operationId) &&
        !partOfProgram &&
        context.can('write_enrollment')
      );
    case 'invoice':
      return (
        organizationId === context.organizationId && context.can('read_finance')
      );
    default:
      return true;
  }
}

/** Matches grouped by what they are, leaving out empty groups. */
export function recordGroups(
  matches: readonly RecordMatch[],
  session: SessionData,
): WorkspaceSearchGroup[] {
  const context = navigationContext(session);
  const partOfProgram = siteIsPartOfProgram(session.workspace);
  return groups
    .map(({ id, label, kinds }) => ({
      id: `records-${id}`,
      label,
      items: matches
        .filter((match) =>
          (kinds as readonly RecordMatch['kind'][]).includes(match.kind),
        )
        .flatMap((match) => {
          const href = pageOffered(match, context, partOfProgram)
            ? matchPath(match)
            : null;
          return href
            ? [
                {
                  id: href,
                  label: match.title,
                  ...(match.detail ? { detail: match.detail } : {}),
                },
              ]
            : [];
        }),
    }))
    .filter((group) => group.items.length > 0);
}
