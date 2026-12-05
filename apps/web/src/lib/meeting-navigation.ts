/** The launch API returns an access-controlled provider URL. Never persist it. */
export function safeMeetingUrl(value: string): string {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('The meeting returned an unsupported secure address.');
  }
  return url.href;
}
