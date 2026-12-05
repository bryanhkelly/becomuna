const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const classroomJoinPath = '/learning/classroom-connect';

export function isClassroomId(value: string): boolean {
  return uuid.test(value);
}

/** A code is a locator and short-lived secret, never enrollment or authority. */
export function parseClassroomCode(value: string) {
  const parts = value.trim().split('.');
  const [occurrenceId, runId, pairingToken] = parts;
  if (
    parts.length !== 3 ||
    !occurrenceId ||
    !runId ||
    !pairingToken ||
    !parts.every(isClassroomId)
  )
    return undefined;
  return { occurrenceId, runId, pairingToken };
}

export function classroomCodeFromFragment(fragment: string): string {
  if (!fragment.startsWith('#code=')) return '';
  const code = fragment.slice(6);
  return parseClassroomCode(code) ? code : '';
}

export function classroomJoinUrl(origin: string, code: string): string {
  if (!parseClassroomCode(code)) throw new Error('Invalid classroom code');
  const url = new URL(classroomJoinPath, origin);
  url.hash = `code=${code}`;
  return url.toString();
}
