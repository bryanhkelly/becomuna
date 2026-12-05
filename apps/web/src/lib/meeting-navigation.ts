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
    throw new Error(
      'The meeting returned an unrecognized provider destination.',
    );
  }
  return url.href;
}

/** UI preflight only. Canonical meeting recognition and authorization stay on the API. */
export function requireSupportedMeetingUrl(value: string): string {
  const href = safeMeetingUrl(value);
  const url = new URL(href);
  const host = url.hostname.toLowerCase();
  const path = url.pathname;
  const zoom =
    host === 'zoom.us' ||
    host === 'zoomgov.com' ||
    host.endsWith('.zoom.us') ||
    host.endsWith('.zoomgov.com');
  const teams = host === 'teams.microsoft.com' || host === 'teams.live.com';
  const supported =
    !url.port &&
    ((zoom &&
      (/^\/(?:j|w)\/\d{9,11}\/?$/.test(path) ||
        /^\/my\/[A-Za-z0-9._-]{1,200}\/?$/.test(path))) ||
      (teams &&
        (/^\/l\/meetup-join\/[^/]+\/\d+\/?$/.test(path) ||
          /^\/meet\/[A-Za-z0-9_-]+\/?$/.test(path))) ||
      (host === 'meet.google.com' &&
        /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(path)));
  if (!supported) {
    throw new Error(
      'Use a recognized Zoom, Teams, or Google Meet joining link.',
    );
  }
  return href;
}
