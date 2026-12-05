/** The launch API returns an access-controlled provider URL. Never persist it. */
export function safeMeetingUrl(value: string, provider?: string): string {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('The meeting returned an unsupported secure address.');
  }
  const host = url.hostname.toLowerCase();
  const domains: Record<string, readonly string[]> = {
    zoom: ['zoom.us', 'zoomgov.com'],
    teams: ['teams.microsoft.com', 'teams.live.com'],
    google_meet: ['meet.google.com'],
  };
  const allowed = provider ? domains[provider] : Object.values(domains).flat();
  if (
    !allowed ||
    !allowed.some((domain) => host === domain || host.endsWith('.' + domain))
  ) {
    throw new Error('The meeting returned an unrecognized provider destination.');
  }
  return url.href;
}
