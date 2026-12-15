/** Presentation metadata for current source facts, not a second semantic engine. */
export type ProgressSource = {
  completedActivityCount: number;
  activityCount: number;
  verifiedLearningMinutes: string;
  activeStudySeconds: number;
};

export function activityPartition(source: ProgressSource) {
  const completed = source.completedActivityCount;
  const total = source.activityCount;
  if (
    !Number.isSafeInteger(completed) ||
    !Number.isSafeInteger(total) ||
    completed < 0 ||
    total < 0 ||
    completed > total
  ) {
    return null;
  }
  return {
    total,
    points: [
      { id: 'completed', label: 'Completed', value: completed },
      { id: 'remaining', label: 'Not completed', value: total - completed },
    ],
  };
}

export function classProgressContexts(scope: string, readAt: string) {
  const base = {
    population: 'One authorized Class enrollment',
    aggregation: 'Current enrollment projection supplied by the API',
    scope,
    period: 'Current enrollment, not a historical interval',
    timeBasis:
      'Current persisted state; read timestamp is not source freshness',
    asOf: readAt,
    source: 'GET /api/v1/classes/{classId}/learning-progress',
    verification:
      'Canonical API response; not a certified reporting observation',
    missingValues: 'Unavailable is not zero. No historical baseline supplied.',
  };
  return {
    activities: {
      ...base,
      id: 'class-progress.activity-completion',
      definition: 'Completed curriculum activities out of the activity count.',
      unit: 'count' as const,
    },
    minutes: {
      ...base,
      id: 'class-progress.verified-learning-minutes',
      definition: 'Verified learning minutes returned for the enrollment.',
      unit: 'minutes' as const,
    },
    seconds: {
      ...base,
      id: 'class-progress.active-study-seconds',
      definition:
        'Recorded active study time in seconds, not verified minutes.',
      unit: 'count' as const,
    },
  };
}

export function progressMeasureValues(source: ProgressSource) {
  const partition = activityPartition(source);
  return {
    activities: partition
      ? `${source.completedActivityCount} / ${source.activityCount}`
      : 'Unavailable',
    minutes: /^\d+(\.\d+)?$/.test(source.verifiedLearningMinutes)
      ? source.verifiedLearningMinutes
      : 'Unavailable',
    seconds:
      Number.isSafeInteger(source.activeStudySeconds) &&
      source.activeStudySeconds >= 0
        ? source.activeStudySeconds
        : 'Unavailable',
    partition,
  };
}

/** Only a complete, unique personal calendar read can support a period count. */
export function calendarPeriodCounts(
  items: readonly { id: string; source: 'learning' | 'event' | 'personal' }[],
  complete: boolean,
) {
  if (
    !complete ||
    new Set(items.map((item) => item.id)).size !== items.length
  ) {
    return null;
  }
  if (
    items.some((item) => item.source !== 'learning' && item.source !== 'event')
  )
    return null;
  const learning = items.filter((item) => item.source === 'learning').length;
  return { total: items.length, learning, events: items.length - learning };
}
