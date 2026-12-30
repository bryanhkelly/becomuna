import type { paths } from '@becomuna/sdk';
import { formatDateTime } from './format.js';
import { futureInstant } from './future-instant.js';

/**
 * Sharing a learner's record with one of a class's teachers for a set time.
 * The API decides who may share, with whom and for how long.
 */
export type RecordShare =
  paths['/api/v1/learners/{learnerId}/record-shares']['get']['responses'][200]['content']['application/json']['items'][number];
export type RecordShareOption =
  paths['/api/v1/learners/{learnerId}/record-share-options']['get']['responses'][200]['content']['application/json']['items'][number];

/** One class and teacher pair, as a form choice. */
export function shareOptionValue(option: RecordShareOption): string {
  return `${option.classEnrollmentId}:${option.granteeId}`;
}

/** When a share ends, as the API stores it, no later than the choice allows. */
export function shareEnd(
  value: unknown,
  latest: string,
  now = Date.now(),
): string {
  const end = futureInstant(value, now);
  if (Date.parse(end) > Date.parse(latest))
    throw new Error(`Choose a time no later than ${formatDateTime(latest)}.`);
  return end;
}

/** What can be said about the time before a teacher is chosen. */
export function shareEndProblem(value: unknown): string | undefined {
  try {
    futureInstant(value);
    return undefined;
  } catch (cause) {
    return cause instanceof Error ? cause.message : 'Enter a date and time.';
  }
}
