/**
 * Quiet hours hold notification email in a daily window in the
 * person's own time zone (docs/engineering/NOTIFICATION-CHANNEL-STANDARD.md).
 * Security and emergency email is never held. In-app notifications are not
 * affected.
 */
export interface QuietHours {
  startsAt: string;
  endsAt: string;
  timeZone: string;
}

export interface QuietHoursDraft extends QuietHours {
  on: boolean;
}

export const defaultQuietHours = { startsAt: '21:00', endsAt: '07:00' };

const clockTime = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** The form state for a saved setting, or the defaults in the viewer's zone. */
export function quietHoursDraft(
  saved: QuietHours | null | undefined,
  viewerTimeZone: string,
): QuietHoursDraft {
  return saved
    ? { on: true, ...saved }
    : { on: false, ...defaultQuietHours, timeZone: viewerTimeZone };
}

/** A reason the draft cannot be saved, or undefined when it can. */
export function quietHoursProblem(draft: QuietHoursDraft): string | undefined {
  if (!draft.on) return undefined;
  if (!clockTime.test(draft.startsAt) || !clockTime.test(draft.endsAt))
    return 'Enter a start and end time.';
  if (draft.startsAt === draft.endsAt)
    return 'The start and end times must be different.';
  if (!draft.timeZone) return 'Choose a time zone.';
  return undefined;
}

/** Whether saving the draft would change what is stored. */
export function quietHoursChanged(
  draft: QuietHoursDraft,
  saved: QuietHours | null | undefined,
): boolean {
  if (!draft.on) return Boolean(saved);
  return (
    !saved ||
    saved.startsAt !== draft.startsAt ||
    saved.endsAt !== draft.endsAt ||
    saved.timeZone !== draft.timeZone
  );
}

/** The IANA zones to offer, always including the current and viewer zones. */
export function quietHoursTimeZoneOptions(
  current: string,
  viewerTimeZone: string,
  supported: readonly string[] = supportedTimeZones(),
): { id: string; label: string }[] {
  const zones = new Set(supported);
  for (const zone of [current, viewerTimeZone]) if (zone) zones.add(zone);
  return [...zones]
    .sort((a, b) => a.localeCompare(b))
    .map((id) => ({ id, label: id.replaceAll('_', ' ') }));
}

function supportedTimeZones(): readonly string[] {
  const intl = Intl as typeof Intl & {
    supportedValuesOf?: (key: 'timeZone') => string[];
  };
  return intl.supportedValuesOf?.('timeZone') ?? ['UTC'];
}

/** A one-line summary of the saved setting. */
export function quietHoursSummary(
  saved: QuietHours | null | undefined,
): string {
  return saved
    ? `Notification email waits from ${saved.startsAt} to ${saved.endsAt} (${saved.timeZone.replaceAll('_', ' ')}).`
    : 'Quiet hours are off. Notification email is sent when it is ready.';
}
