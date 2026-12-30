import type { EmbeddedImage } from './award-document.js';

/** The longest side a logo may have, so a small file cannot unpack into a
 * picture that exhausts the renderer. */
export const logoMaxSide = 4000;

/** Reads a PNG's or JPEG's size from its own header. The declared type is not
 * trusted. Anything else, or a picture too large to print, is undefined. */
export function logoImage(bytes: Uint8Array): EmbeddedImage | undefined {
  const data = Buffer.from(bytes);
  const found = pngSize(data) ?? jpegSize(data);
  return found &&
    Math.min(found.width, found.height) >= 1 &&
    Math.max(found.width, found.height) <= logoMaxSide
    ? { type: found.type, bytes }
    : undefined;
}

function pngSize(data: Buffer) {
  return data.length > 24 &&
    data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
    data.toString('latin1', 12, 16) === 'IHDR'
    ? {
        type: 'image/png' as const,
        width: data.readUInt32BE(16),
        height: data.readUInt32BE(20),
      }
    : undefined;
}

function jpegSize(data: Buffer) {
  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8) return undefined;
  let at = 2;
  while (at + 9 <= data.length && data[at] === 0xff) {
    const marker = data[at + 1] ?? 0;
    // Frame headers are C0 to CF, except the three tables among them.
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    )
      return {
        type: 'image/jpeg' as const,
        height: data.readUInt16BE(at + 5),
        width: data.readUInt16BE(at + 7),
      };
    at += 2 + data.readUInt16BE(at + 2);
  }
  return undefined;
}
