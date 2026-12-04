/** Provider-neutral comparison of one already-bound calendar occurrence.
 * No provider access, mutation, credential handling or authority decision.
 * Callers must resolve current authorization before obtaining these facts.
 */
export interface CalendarBindingBaseline {
  canonicalId: string;
  canonicalRevision: number;
  remoteId: string;
  remoteVersion: string;
  remoteState: 'active' | 'cancelled';
}

export interface CanonicalCalendarRevision {
  id: string;
  revision: number;
  state: 'active' | 'cancelled';
}

export type RemoteCalendarObservation =
  | { kind: 'unknown' }
  | {
      kind: 'observed';
      id: string;
      version: string;
      state: 'active' | 'cancelled';
    };

export type CalendarReconciliation =
  | 'unchanged'
  | 'propose_update'
  | 'propose_cancellation'
  | 'review_remote'
  | 'conflict'
  | 'unavailable'
  | 'blocked';

function validIdentity(value: string): boolean {
  return value.length > 0 && value.length <= 1024 && !/\p{Cc}/u.test(value);
}

function validRevision(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 1;
}

/** Conservative three-way comparison. A cancelled observation is an
 * explicit provider tombstone; omission or failed reads are unknown.
 * Revisions are local monotone values; remote versions are opaque.
 */
export function reconcileCalendarBinding(
  baseline: Readonly<CalendarBindingBaseline>,
  canonical: Readonly<CanonicalCalendarRevision>,
  remote: Readonly<RemoteCalendarObservation>,
): CalendarReconciliation {
  if (
    !validIdentity(baseline.canonicalId) ||
    !validIdentity(baseline.remoteId) ||
    !validIdentity(baseline.remoteVersion) ||
    !validRevision(baseline.canonicalRevision) ||
    !validRevision(canonical.revision) ||
    canonical.id !== baseline.canonicalId ||
    canonical.revision < baseline.canonicalRevision ||
    !['active', 'cancelled'].includes(canonical.state) ||
    !['active', 'cancelled'].includes(baseline.remoteState)
  ) {
    return 'blocked';
  }
  if (remote.kind === 'unknown') return 'unavailable';
  if (
    remote.id !== baseline.remoteId ||
    !validIdentity(remote.version) ||
    !['active', 'cancelled'].includes(remote.state)
  ) {
    return 'blocked';
  }
  if (
    remote.version === baseline.remoteVersion &&
    remote.state !== baseline.remoteState
  ) {
    return 'conflict';
  }
  const localChanged = canonical.revision !== baseline.canonicalRevision;
  const remoteChanged = remote.version !== baseline.remoteVersion;
  if (localChanged && remoteChanged) return 'conflict';
  if (remoteChanged) return 'review_remote';
  if (!localChanged) {
    return canonical.state === remote.state ? 'unchanged' : 'conflict';
  }
  if (canonical.state === 'cancelled') return 'propose_cancellation';
  if (remote.state === 'cancelled') return 'conflict';
  return 'propose_update';
}
