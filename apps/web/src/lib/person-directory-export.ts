import { dayOf } from './calendar-time.js';
import { readableCode, toCsv } from './person-record.js';

export type DirectoryExportPerson = {
  personId: string;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  roles: readonly {
    roleCode: string;
    scopeKind: string;
    scopeId: string;
    state: string;
  }[];
};

const stateLabels: Record<string, string> = {
  active: 'active',
  pending: 'invited',
  scheduled: 'scheduled',
};

/**
 * The filtered directory as CSV: one row per person, their roles in one cell.
 * Only what the directory read already returned to this viewer is included.
 */
export function directoryCsv(
  people: readonly DirectoryExportPerson[],
  scopeNames: ReadonlyMap<string, string>,
) {
  return toCsv([
    ['Family name', 'Given name', 'Preferred name', 'Roles', 'Person ID'],
    ...people.map((person) => [
      person.familyName,
      person.givenName,
      person.preferredName ?? '',
      person.roles
        .map(
          (role) =>
            `${readableCode(role.roleCode)} at ${scopeNames.get(role.scopeId) ?? readableCode(role.scopeKind)} (${stateLabels[role.state] ?? role.state})`,
        )
        .join('; '),
      person.personId,
    ]),
  ]);
}

export function directoryExportFilename(now = new Date()) {
  return `people-${dayOf(now)}.csv`;
}

/** Save CSV text as a file. Nothing leaves the browser. */
export function downloadCsv(filename: string, text: string) {
  const url = URL.createObjectURL(
    // A byte-order mark lets spreadsheet software read UTF-8 names correctly.
    new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8' }),
  );
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
