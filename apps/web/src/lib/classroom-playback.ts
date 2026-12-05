import type { ClassroomState } from './classroom-state.js';

export type Playback = NonNullable<ClassroomState['playback']>;

/** Use server timestamps rather than the learner's wall clock. */
export function projectedPosition(playback: Playback, elapsedMs = 0): number {
  const serverElapsed =
    Date.parse(playback.serverTime) - Date.parse(playback.occurredAt);
  const elapsed = playback.playing
    ? Math.max(0, serverElapsed + elapsedMs) / 1000
    : 0;
  return Math.max(0, playback.positionSeconds + elapsed);
}

export function classroomMediaInFocus(
  playback: Playback | null,
  activity: ClassroomState['activities'][number] | undefined,
): boolean {
  return Boolean(
    playback &&
    (!activity ||
      Date.parse(playback.occurredAt) >= Date.parse(activity.releasedAt)),
  );
}
