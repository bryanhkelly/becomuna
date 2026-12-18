/**
 * A summary replaces one-at-a-time activity email (grades, feedback and
 * messages) with one daily or weekly email at a chosen time in the person's
 * time zone (docs/engineering/NOTIFICATION-CHANNEL-STANDARD.md). Email that
 * needs attention, receipts and records, and security email stay immediate.
 */
export type DigestCadence = 'daily' | 'weekly';

export interface DigestSchedule {
  cadence: DigestCadence;
  sendAt: string;
  weekday: number | null;
  timeZone: string;
}

export type DigestMode = 'immediate' | DigestCadence;

export interface DigestDraft {
  mode: DigestMode;
  sendAt: string;
  weekday: number;
  timeZone: string;
}

/** ISO weekdays: Monday is 1. */
export const digestWeekdays = [
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
  { value: 7, label: 'Sunday' },
] as const;

export const digestModes: readonly { value: DigestMode; label: string }[] = [
  { value: 'immediate', label: 'One email per update' },
  { value: 'daily', label: 'Daily summary' },
  { value: 'weekly', label: 'Weekly summary' },
];

export function isDigestMode(value: string): value is DigestMode {
  return digestModes.some((mode) => mode.value === value);
}

const clockTime = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** The form state for a saved schedule, or the defaults in the viewer's zone. */
export function digestDraft(
  saved: DigestSchedule | null | undefined,
  viewerTimeZone: string,
): DigestDraft {
  return saved
    ? {
        mode: saved.cadence,
        sendAt: saved.sendAt,
        weekday: saved.weekday ?? 1,
        timeZone: saved.timeZone,
      }
    : {
        mode: 'immediate',
        sendAt: '08:00',
        weekday: 1,
        timeZone: viewerTimeZone,
      };
}

/** The request body for a summary, or null for one email per update. */
export function digestBody(draft: DigestDraft) {
  if (draft.mode === 'immediate') return null;
  return {
    cadence: draft.mode,
    sendAt: draft.sendAt,
    ...(draft.mode === 'weekly' ? { weekday: draft.weekday } : {}),
    timeZone: draft.timeZone,
  };
}

/** A reason the draft cannot be saved, or undefined when it can. */
export function digestProblem(draft: DigestDraft): string | undefined {
  if (draft.mode === 'immediate') return undefined;
  if (!clockTime.test(draft.sendAt)) return 'Enter a time for the summary.';
  if (draft.mode === 'weekly' && !(draft.weekday >= 1 && draft.weekday <= 7))
    return 'Choose a day for the summary.';
  if (!draft.timeZone) return 'Choose a time zone.';
  return undefined;
}

/** Whether saving the draft would change what is stored. */
export function digestChanged(
  draft: DigestDraft,
  saved: DigestSchedule | null | undefined,
): boolean {
  const body = digestBody(draft);
  if (!body) return Boolean(saved);
  return (
    !saved ||
    saved.cadence !== body.cadence ||
    saved.sendAt !== body.sendAt ||
    (saved.weekday ?? undefined) !== body.weekday ||
    saved.timeZone !== body.timeZone
  );
}

/** A one-line summary of the saved schedule. */
export function digestSummary(
  saved: DigestSchedule | null | undefined,
): string {
  if (!saved) return 'Update email is sent one at a time.';
  const zone = saved.timeZone.replaceAll('_', ' ');
  if (saved.cadence === 'daily')
    return `Update email arrives as one summary every day at ${saved.sendAt} (${zone}).`;
  const day =
    digestWeekdays.find((weekday) => weekday.value === saved.weekday)?.label ??
    'week';
  return `Update email arrives as one summary every ${day} at ${saved.sendAt} (${zone}).`;
}
