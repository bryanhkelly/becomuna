const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const pairingAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const shortPairing = /^[A-HJ-NP-Z2-9]{16}$/;

/** 80 bits of randomness, using the existing server-side digest and expiry. */
export function createClassroomPairingToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => pairingAlphabet[byte & 31]).join('');
}

export function normalizeClassroomPairingToken(
  value: string,
): string | undefined {
  const token = value.trim();
  if (isClassroomId(token)) return token;
  const compact = token.replace(/[ -]/g, '').toUpperCase();
  return shortPairing.test(compact) ? compact : undefined;
}

export function classroomJoinPathForRun(runId: string): string {
  if (!isClassroomId(runId)) throw new Error('Invalid classroom run');
  return `${classroomJoinPath}?run=${runId}`;
}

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
    !isClassroomId(occurrenceId) ||
    !isClassroomId(runId) ||
    !normalizeClassroomPairingToken(pairingToken)
  )
    return undefined;
  return {
    occurrenceId,
    runId,
    pairingToken: normalizeClassroomPairingToken(pairingToken)!,
  };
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

/** Accept a pasted join link without navigating to or fetching an external URL. */
export function classroomCodeFromInput(value: string, origin: string): string {
  const input = value.trim();
  if (parseClassroomCode(input)) return input;
  try {
    const url = new URL(input);
    if (
      url.origin !== new URL(origin).origin ||
      url.username ||
      url.password ||
      url.pathname !== classroomJoinPath ||
      url.search
    ) {
      return '';
    }
    return classroomCodeFromFragment(url.hash);
  } catch {
    return '';
  }
}

/** A token alone needs a server-authorized run; never search globally by token. */
export function classroomPairingForRun(
  value: string,
  run: { runId: string; occurrenceId: string } | undefined,
) {
  const full = parseClassroomCode(value);
  if (full) return full;
  if (!run || !isClassroomId(run.runId) || !isClassroomId(run.occurrenceId))
    return undefined;
  const pairingToken = normalizeClassroomPairingToken(value);
  if (!pairingToken) return undefined;
  return { ...run, pairingToken };
}
