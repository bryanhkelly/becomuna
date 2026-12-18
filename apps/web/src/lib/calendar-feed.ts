/** Absolute subscription address for a feed path from the API origin. */
export function calendarFeedAddress(path: string, apiBaseUrl: string): string {
  return new URL(path, `${apiBaseUrl.replace(/\/$/, '')}/`).toString();
}
