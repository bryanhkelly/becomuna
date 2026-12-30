import { familyPath } from './family.js';
import { recordPath } from './record-routes.js';

/** Home dashboard actions for workspace projection records; presentation only. */
type SectionKind =
  | 'teaching_classes'
  | 'learning_classes'
  | 'conferences'
  | 'dependents'
  | 'admissions'
  | 'academic_records'
  | 'facilitation';

const kindLabel: Record<SectionKind, string> = {
  teaching_classes: 'Teaching',
  learning_classes: 'Learning',
  conferences: 'Conference',
  dependents: 'Family',
  admissions: 'Application',
  academic_records: 'Academic record',
  facilitation: 'Session duty',
};

export function readableState(value: string) {
  const text = value.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The single next action for a workspace record, by its projection kind. */
export function workspaceRecordAction(
  kind: string,
  details: Readonly<Record<string, unknown>>,
  capabilities: readonly string[],
  itemId?: string,
): { href: string; label: string } | null {
  const id = (name: string) =>
    typeof details[name] === 'string' ? encodeURIComponent(details[name]) : '';
  switch (kind) {
    case 'teaching_classes':
      return id('classId')
        ? {
            href: recordPath({
              kind: 'class',
              classId: id('classId'),
              view: { as: 'teaching' },
            }),
            label: 'Manage class',
          }
        : null;
    case 'learning_classes':
      return id('classId')
        ? {
            href: recordPath({
              kind: 'class',
              classId: id('classId'),
              view: { as: 'learner' },
            }),
            label: 'Continue learning',
          }
        : null;
    case 'conferences':
      return {
        href: itemId
          ? recordPath({ kind: 'conference', conferenceId: itemId })
          : '/conferences',
        label: 'Open conference',
      };
    case 'dependents':
      return {
        href: familyPath(
          typeof details['personId'] === 'string'
            ? details['personId']
            : undefined,
        ),
        label: 'View family records',
      };
    case 'admissions':
      if (capabilities.includes('write_enrollment'))
        return {
          href: `/enrollments?deploymentId=${id('deploymentId')}&personId=${id('personId')}`,
          label: 'Review application',
        };
      return id('deploymentId')
        ? {
            href: `${recordPath({
              kind: 'offering',
              deploymentId: id('deploymentId'),
            })}${id('personId') ? `?personId=${id('personId')}` : ''}`,
            label: 'View application',
          }
        : null;
    case 'academic_records':
      return capabilities.some((capability) =>
        /^(read|write|issue)_academic_record$/.test(capability),
      )
        ? {
            href: id('personId')
              ? `/registrar?learnerId=${id('personId')}`
              : '/registrar',
            label: 'Open records',
          }
        : { href: '/learning/records', label: 'View my records' };
    case 'facilitation':
      return { href: '/facilitation', label: 'Open session duties' };
    default:
      return null;
  }
}

export function workspaceKindLabel(kind: string): string {
  return kindLabel[kind as SectionKind] ?? readableState(kind);
}
