import { resolveLocator, type Extraction, type Locator } from './extraction.js';

export interface SourceChunk {
  locator: Locator;
  text: string;
}

/** Bounds UTF-16 input size, retaining exact raw offsets and hierarchical context.
 * This is not a token-budget estimator; callers must also enforce provider limits.
 */
export function chunkExtraction(
  extraction: Extraction,
  maxCharacters: number,
  overlap: number,
): SourceChunk[] {
  if (
    !Number.isSafeInteger(maxCharacters) ||
    maxCharacters < 2 ||
    !Number.isSafeInteger(overlap) ||
    overlap < 0 ||
    overlap >= maxCharacters - 1
  )
    throw new Error('Invalid chunk limits');
  const chunks: SourceChunk[] = [];
  const splitsSurrogate = (position: number) =>
    /[\uD800-\uDBFF]/.test(extraction.raw.charAt(position - 1)) &&
    /[\uDC00-\uDFFF]/.test(extraction.raw.charAt(position));
  for (const section of extraction.sections) {
    let start = section.start;
    while (start < section.end) {
      let end = Math.min(start + maxCharacters, section.end);
      if (splitsSurrogate(end)) end--;
      if (end < section.end) {
        const boundary = extraction.raw.lastIndexOf('\n', end - 1) + 1;
        if (boundary > start + overlap + 1) end = boundary;
      }
      const locator = {
        sourceDigest: extraction.sourceDigest,
        extractionDigest: extraction.digest,
        path: section.path,
        start,
        end,
      };
      chunks.push({ locator, text: resolveLocator(extraction, locator) });
      if (end === section.end) break;
      start = end - overlap;
      if (splitsSurrogate(start)) start++;
    }
  }
  return chunks;
}
