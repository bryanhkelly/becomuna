/** Validate the canonical API endpoint a web build is bound to. Shared by
 * the production build, which refuses to emit an unbound artifact, and the
 * runtime configuration. */
export function parseApiBaseUrl(value: string | undefined): string {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) {
    throw new Error('VITE_API_BASE_URL is required.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('VITE_API_BASE_URL must be an absolute HTTP(S) URL.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('VITE_API_BASE_URL must be an absolute HTTP(S) URL.');
  }
  return parsed.toString().replace(/\/$/, '');
}
