import type { paths } from '@becomuna/sdk';

export type HoursSession =
  paths['/api/v1/learning-hours']['get']['responses'][200]['content']['application/json']['items'][number];
type HoursPath = paths['/api/v1/class-sessions/{occurrenceId}/learning-hours'];
export type HoursRow =
  HoursPath['get']['responses'][200]['content']['application/json']['items'][number];
type HoursEntry =
  HoursPath['post']['requestBody']['content']['application/json']['entries'][number];

/** What the person typed, by participant. */
export type HoursDraft = Readonly<
  Record<string, { minutes: string; reason: string }>
>;

/** The standing decision, else the proposal, else blank for a person to fill. */
export function startingMinutes(row: HoursRow): string {
  const minutes = row.waiting
    ? row.proposedMinutes
    : (row.minutes ?? row.proposedMinutes);
  return minutes === null ? '' : `${minutes}`;
}

function entered(row: HoursRow, draft: HoursDraft) {
  const typed = draft[row.participantId];
  const text = (typed?.minutes ?? startingMinutes(row)).trim();
  return {
    minutes: /^\d{1,4}$/.test(text) ? Number(text) : undefined,
    reason: typed?.reason.trim() ?? '',
  };
}

/** Rows that need a decision, or whose decision the person changed. */
function decided(rows: readonly HoursRow[], draft: HoursDraft) {
  return rows.filter(
    (row) =>
      row.mayConfirm && (row.waiting || draft[row.participantId] !== undefined),
  );
}

/** Why the session cannot be confirmed yet. */
export function hoursProblem(
  rows: readonly HoursRow[],
  draft: HoursDraft,
): string | undefined {
  const chosen = decided(rows, draft);
  if (!chosen.length) return 'Nothing here has changed.';
  for (const row of chosen) {
    const { minutes, reason } = entered(row, draft);
    if (minutes === undefined || minutes > 1440)
      return `Enter the minutes for ${row.learnerName}, from 0 to 1440.`;
    if (minutes > 0 && row.proposedMinutes === 0)
      return `${row.learnerName} was not there, so their time must be 0. Correct the attendance first.`;
    const changes = row.waiting
      ? row.proposedMinutes !== null && minutes !== row.proposedMinutes
      : minutes !== (row.minutes ?? 0);
    if (changes && !reason) return `Say why ${row.learnerName}'s time differs.`;
  }
  return undefined;
}

export function hoursEntries(
  rows: readonly HoursRow[],
  draft: HoursDraft,
): HoursEntry[] {
  return decided(rows, draft).map((row) => {
    const { minutes, reason } = entered(row, draft);
    return {
      participantId: row.participantId,
      attendanceId: row.attendanceId,
      previousId: row.timeId,
      minutes: minutes ?? 0,
      ...(reason ? { reason } : {}),
    };
  });
}
