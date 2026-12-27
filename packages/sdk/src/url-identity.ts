/**
 * Browser URL representation of a canonical UUID (128 bits, 22 base64url
 * characters). This is reversible encoding, not an authorization credential.
 * Domain commands and generated API contracts retain canonical UUIDs.
 */
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tokenPattern = /^[A-Za-z0-9_-]{22}$/;
const alphabet =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function encodeUuidForPath(value: string): string {
  if (!uuidPattern.test(value)) {
    throw new Error('Expected canonical UUID');
  }
  const hex = value.replaceAll('-', '').toLowerCase();
  let output = '';
  let buffer = 0;
  let bits = 0;
  for (let index = 0; index < 32; index += 2) {
    buffer = (buffer << 8) | Number.parseInt(hex.slice(index, index + 2), 16);
    bits += 8;
    while (bits >= 6) {
      bits -= 6;
      output += alphabet.charAt((buffer >>> bits) & 63);
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) {
    output += alphabet.charAt((buffer << (6 - bits)) & 63);
  }
  return output;
}

export function decodeUuidPathParam(value: string): string | null {
  if (uuidPattern.test(value)) {
    return value.toLowerCase();
  }
  if (!tokenPattern.test(value)) {
    return null;
  }
  let buffer = 0;
  let bits = 0;
  let hex = '';
  for (const character of value) {
    buffer = (buffer << 6) | alphabet.indexOf(character);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      hex += ((buffer >>> bits) & 255).toString(16).padStart(2, '0');
    }
    buffer &= (1 << bits) - 1;
  }
  if (hex.length !== 32 || buffer !== 0) {
    return null;
  }
  const uuid = [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
  return encodeUuidForPath(uuid) === value ? uuid : null;
}

export function compactResourceId(value: string): string {
  const uuid = decodeUuidPathParam(value);
  if (uuid === null) {
    throw new Error('Invalid resource identifier');
  }
  return encodeUuidForPath(uuid);
}

const longestSlug = 60;

/** A readable, lower-case label for an address. Never an identifier. */
export function addressSlug(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'\u2019]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length <= longestSlug) return slug;
  const cut = slug.slice(0, longestSlug + 1);
  const word = cut.lastIndexOf('-');
  return cut.slice(0, word > 0 ? word : longestSlug);
}

/**
 * One record as an address segment: `algebra-1-<short id>`, or the short id
 * alone without a name. Records can share a name and names can change, so only
 * the id at the end identifies the record.
 */
export function namedResourceSegment(id: string, name = ''): string {
  const compact = compactResourceId(id);
  const slug = addressSlug(name);
  return slug ? `${slug}-${compact}` : compact;
}

/** Reads a UUID, a short id, or a name followed by a short id. */
export function parseResourceSegment(
  segment: string,
): { id: string; slug: string } | null {
  const whole = decodeUuidPathParam(segment);
  if (whole) return { id: whole, slug: '' };
  // The short id alphabet includes "-", so its fixed length finds it.
  const slug = segment.slice(0, -23);
  if (segment.at(-23) !== '-' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return null;
  }
  const id = decodeUuidPathParam(segment.slice(-22));
  return id ? { id, slug } : null;
}
