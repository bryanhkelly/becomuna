import { personName, type PersonRecord } from './person-record.js';
import { recordPath } from './record-routes.js';

/** Only a person actually read in the selected organization may seed the form. */
export function staffHandoffSelection(
  organizationId: string,
  personId: string,
  record:
    | Pick<
        PersonRecord,
        | 'organizationId'
        | 'personId'
        | 'givenName'
        | 'familyName'
        | 'preferredName'
      >
    | null
    | undefined,
): { personId: string; label: string } | null {
  if (
    !organizationId ||
    !personId ||
    record?.organizationId !== organizationId ||
    record.personId !== personId
  ) {
    return null;
  }
  return { personId: record.personId, label: personName(record) };
}

/** A different workspace, class or handoff is a new command draft. */
export function classStaffingDraftKey(
  scopeKey: string,
  classId: string,
  handoffPersonId: string,
  resolvedPersonId: string,
): string {
  return JSON.stringify([scopeKey, classId, handoffPersonId, resolvedPersonId]);
}

export function classStaffingPath(classId: string, personId: string): string {
  return (
    recordPath({ kind: 'class', classId }) +
    `?staffPersonId=${encodeURIComponent(personId)}#assign-staff`
  );
}

export function personTeachingPath(
  organizationId: string,
  personId: string,
): string {
  return (
    recordPath({ kind: 'person', organizationId, personId }) +
    '?section=teaching'
  );
}
