/** A public hostname is a lookup key, never an arbitrary request URL. */
export function normalizePublicHostname(input: string): string | null {
  const hostname = input.trim().toLowerCase();
  if (hostname.length > 253 || hostname.length < 4) return null;
  const labels = hostname.split('.');
  if (labels.length < 2) return null;
  if (
    !labels.every((label) =>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
    )
  ) {
    return null;
  }
  return hostname;
}
