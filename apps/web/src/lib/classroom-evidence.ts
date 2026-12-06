import type { ClassroomState } from './classroom-state.js';

export interface ClassroomEvidenceSession {
  id: string;
  classId: string;
  runId: string | null;
  startsAt: string;
  siteId: string | null;
}

/** A local calendar interval, not a fixed number of hours across DST. */
export function classroomEvidencePeriod(start: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return null;
  const from = new Date(start + 'T00:00:00');
  if (
    !Number.isFinite(from.getTime()) ||
    from.getFullYear() !== Number(start.slice(0, 4)) ||
    from.getMonth() + 1 !== Number(start.slice(5, 7)) ||
    from.getDate() !== Number(start.slice(8, 10))
  ) {
    return null;
  }
  const to = new Date(from);
  to.setDate(to.getDate() + 28);
  return { startsAt: from.toISOString(), endsAt: to.toISOString() };
}

export function classroomEvidenceSessions<T extends ClassroomEvidenceSession>(
  rows: readonly T[],
  complete: boolean,
  start: string,
  siteId: string,
) {
  const period = classroomEvidencePeriod(start);
  if (
    !period ||
    !complete ||
    new Set(rows.map((row) => row.id)).size !== rows.length ||
    rows.some((row) => !Number.isFinite(Date.parse(row.startsAt)))
  ) {
    return null;
  }
  const runs = rows.flatMap((row) => (row.runId ? [row.runId] : []));
  if (new Set(runs).size !== runs.length) return null;
  return rows.filter(
    (row) =>
      Date.parse(row.startsAt) >= Date.parse(period.startsAt) &&
      Date.parse(row.startsAt) < Date.parse(period.endsAt) &&
      (!siteId || row.siteId === siteId),
  );
}

/** Never infer unique people, historical pairing, or attendance from responses. */
export function classroomRunEvidence(
  session: ClassroomEvidenceSession,
  state: ClassroomState,
) {
  if (
    state.role !== 'facilitator' ||
    state.runId !== session.runId ||
    state.occurrenceId !== session.id ||
    state.classId !== session.classId
  ) {
    return null;
  }
  const activities = state.activities;
  // The live source returns at most 50 releases; 50 is not proof of coverage.
  if (
    activities.length >= 50 ||
    new Set(activities.map((activity) => activity.id)).size !==
      activities.length ||
    activities.some(
      (activity) =>
        activity.responseCount === null ||
        !Number.isSafeInteger(activity.responseCount) ||
        activity.responseCount < 0,
    )
  ) {
    return null;
  }
  return {
    releases: activities.length,
    closed: activities.filter((activity) => activity.closedAt !== null).length,
    participantActivityResponses: activities.reduce(
      (total, activity) => total + (activity.responseCount ?? 0),
      0,
    ),
  };
}
