/** A boundary is a reason to re-read the server, not a permission decision. */
export function nextRefreshDelay(
  now: number,
  intervalMs: number,
  boundaries: readonly number[] = [],
): number {
  return Math.min(
    intervalMs,
    ...boundaries
      .filter((time) => Number.isFinite(time) && time > now)
      .map((time) => time - now),
  );
}
