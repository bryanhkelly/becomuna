const deferredKey = 'becomuna.app.roles-deferred';

function signature(assignmentIds: readonly string[]): string {
  return [...assignmentIds].sort().join(',');
}

/** "Not now" lasts for this browser session; a newly offered role asks again. */
export function deferRoleAcceptance(assignmentIds: readonly string[]): void {
  try {
    sessionStorage.setItem(deferredKey, signature(assignmentIds));
  } catch {
    // Storage can be unavailable; the screen then returns on the next load.
  }
}

export function roleAcceptanceDeferred(
  assignmentIds: readonly string[],
): boolean {
  try {
    return sessionStorage.getItem(deferredKey) === signature(assignmentIds);
  } catch {
    return false;
  }
}

/** Signing in again asks again. */
export function clearDeferredRoleAcceptance(): void {
  try {
    sessionStorage.removeItem(deferredKey);
  } catch {
    // Nothing was stored.
  }
}
