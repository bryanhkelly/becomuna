import { semanticDigest } from '../../foundation/semantic-identity.js';
import {
  extractPlainText,
  resolveLocator,
  type Extraction,
} from './extraction.js';

/** A distinct derivative; raw offsets always identify the original parser text. */
export function normalizeExtraction(extraction: Extraction) {
  const raw = extractPlainText(new TextEncoder().encode(extraction.raw));
  if (
    raw.digest !== extraction.digest ||
    raw.sourceDigest !== extraction.sourceDigest
  ) {
    throw new Error('Extraction identity mismatch');
  }
  const sections = raw.sections.map((section) => {
    const locator = {
      sourceDigest: raw.sourceDigest,
      extractionDigest: raw.digest,
      ...section,
    };
    return {
      locator,
      text: resolveLocator(raw, locator)
        .replaceAll('\r\n', '\n')
        .normalize('NFC'),
    };
  });
  const schema = 'normalized-source/v1' as const;
  return {
    schema,
    extractionDigest: raw.digest,
    sections,
    digest: semanticDigest(schema, [raw.digest], { sections }),
  };
}
