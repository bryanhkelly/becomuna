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

/** Class and community counts from a complete, unique calendar read.
 * Personal appointments stay out of those counts. An unknown source
 * withholds the measure.
 */
export function calendarPeriodCounts(
  items: readonly { id: string; source: string }[],
  complete: boolean,
) {
  if (
    !complete ||
    new Set(items.map((item) => item.id)).size !== items.length
  ) {
    return null;
  }
  let learning = 0;
  let events = 0;
  let personal = 0;
  for (const item of items) {
    if (item.source === 'learning') learning += 1;
    else if (item.source === 'event') events += 1;
    else if (item.source === 'personal') personal += 1;
    else return null;
  }
  return { total: learning + events, learning, events, personal };
}
