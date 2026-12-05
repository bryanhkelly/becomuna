/** Scoped source projections only, not institutional reporting observations. */
export function completeUnique<T extends { id: string }>(
  items: readonly T[],
  complete: boolean,
): boolean {
  return complete && new Set(items.map((row) => row.id)).size === items.length;
}

export type SubmissionEvidence = {
  id: string;
  evaluationId: string | null;
  expectedHead: number;
  releasedAt: string | null;
};

export function reviewStage(row: SubmissionEvidence) {
  if (!row.evaluationId) return 'No evaluation';
  if (!Number.isSafeInteger(row.expectedHead) || row.expectedHead < 0)
    return 'Unavailable';
  if (row.expectedHead === 0)
    return row.releasedAt ? 'Unavailable' : 'No evaluation revision';
  if (row.releasedAt === null) return 'Head not released';
  return Number.isFinite(Date.parse(row.releasedAt))
    ? 'Head released'
    : 'Unavailable';
}

export function submissionReviewCounts(
  rows: readonly SubmissionEvidence[],
  complete: boolean,
) {
  if (!completeUnique(rows, complete)) return null;
  const stages = [
    'No evaluation',
    'No evaluation revision',
    'Head not released',
    'Head released',
    'Unavailable',
  ] as const;
  const points = stages.map((label) => ({
    id: label,
    label,
    value: rows.filter((row) => reviewStage(row) === label).length,
  }));
  return { total: rows.length, points };
}

export type SessionEvidence = {
  id: string;
  startsAt: string;
  actualStart: string | null;
  actualEnd: string | null;
};

export function recordedInterval(row: SessionEvidence) {
  if (row.actualStart === null && row.actualEnd === null)
    return 'No actual timestamps';
  if (row.actualStart === null || row.actualEnd === null)
    return 'One actual timestamp';
  const start = Date.parse(row.actualStart);
  const end = Date.parse(row.actualEnd);
  return Number.isFinite(start) && Number.isFinite(end) && end >= start
    ? 'Both actual timestamps'
    : 'Invalid actual interval';
}

export function sessionPeriod<T extends SessionEvidence>(
  rows: readonly T[],
  complete: boolean,
  startsAt: string,
  endsAt: string,
) {
  const from = Date.parse(startsAt);
  const to = Date.parse(endsAt);
  if (
    !Number.isFinite(from) ||
    !Number.isFinite(to) ||
    to <= from ||
    !completeUnique(rows, complete) ||
    rows.some((row) => !Number.isFinite(Date.parse(row.startsAt)))
  ) {
    return null;
  }
  const items = rows.filter((row) => {
    const start = Date.parse(row.startsAt);
    return start >= from && start < to;
  });
  const stages = [
    'Both actual timestamps',
    'One actual timestamp',
    'No actual timestamps',
    'Invalid actual interval',
  ];
  return {
    items,
    total: items.length,
    points: stages.map((label) => ({
      id: label,
      label,
      value: items.filter((row) => recordedInterval(row) === label).length,
    })),
  };
}
