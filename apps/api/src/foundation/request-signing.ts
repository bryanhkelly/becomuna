import { createHmac } from 'node:crypto';

/** RFC 3986 encoding, as signed storage requests require. */
export function encode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (character) => '%' + character.charCodeAt(0).toString(16).toUpperCase(),
  );
}

export function hmac(key: string | Buffer, value: string): Buffer {
  return createHmac('sha256', key).update(value).digest();
}

/**
 * Asks storage for a file's own bytes. fetch accepts compressed answers unless
 * told not to, and Cloudflare compresses text such as JSON on the way, which
 * changes the length and encoding every reader here checks.
 */
export const storedBytes = { 'Accept-Encoding': 'identity' };
