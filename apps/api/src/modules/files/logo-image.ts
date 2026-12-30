import type { EmbeddedImage } from './award-document.js';
import { jpegSize, pngSize } from '../../foundation/raster-size.js';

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
