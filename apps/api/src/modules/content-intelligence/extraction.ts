import { semanticDigest, sha256 } from '../../foundation/semantic-identity.js';

export interface Section {
  path: string;
  start: number;
  end: number;
}

export interface PlainTextExtraction {
  schema: 'plain-text-extraction/v1';
  sourceDigest: string;
  digest: string;
  raw: string;
  sections: Section[];
}

/** Local UTF-8 fixture parser; offsets are UTF-16 code units in immutable raw text. */
export function extractPlainText(bytes: Uint8Array): PlainTextExtraction {
  if (bytes.length === 0 || bytes.length > 1_000_000)
    throw new Error('Source size');
  const raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
    bytes,
  );
  if (!raw.trim() || raw.includes('\u0000'))
    throw new Error('Malformed source');
  const sections: Section[] = [];
  const headings: string[] = [];
  let start = 0;
  let path = 'preamble';
  for (const match of raw.matchAll(/^(#{1,6})[ \t]+([^\r\n]+)\r?$/gm)) {
    const index = match.index;
    if (index > start) sections.push({ path, start, end: index });
    const depth = match[1]!.length;
    if (depth > headings.length + 1) throw new Error('Missing heading level');
    headings.length = depth - 1;
    headings.push(match[2]!.trim());
    path = headings.join(' / ');
    start = index;
  }
  sections.push({ path, start, end: raw.length });
  const schema = 'plain-text-extraction/v1' as const;
  const sourceDigest = sha256(bytes);
  const digest = semanticDigest(schema, [sourceDigest], {
    raw,
    sections: sections.map(({ path, start, end }) => ({ path, start, end })),
  });
  return { schema, sourceDigest, digest, raw, sections };
}

export interface PdfPage {
  page: number;
  text: string;
  rasterImages: number;
}

export interface PdfExtraction {
  schema: 'pdf-text-extraction/v1';
  sourceDigest: string;
  digest: string;
  raw: string;
  sections: Section[];
  expectedPages: number;
  pages: PdfPage[];
}

/** Text of a document whose format has sections rather than pages. */
export interface SectionedExtraction {
  schema: 'sectioned-text-extraction/v1';
  sourceDigest: string;
  digest: string;
  raw: string;
  sections: Section[];
  mediaType: string;
  units: string[];
}

export type Extraction =
  PlainTextExtraction | PdfExtraction | SectionedExtraction;

export function buildSectionedExtraction(
  sourceDigest: string,
  mediaType: string,
  input: readonly string[],
): SectionedExtraction {
  const units = [...input];
  if (
    !/^[a-f0-9]{64}$/.test(sourceDigest) ||
    !/^[a-z]+\/[a-z0-9.+-]+$/.test(mediaType) ||
    units.length < 1 ||
    units.length > 500 ||
    units.some(
      (unit) => !unit.trim() || unit.includes('\u0000') || unit.includes('\f'),
    )
  ) {
    throw new Error('Incomplete sectioned extraction');
  }
  const sections: Section[] = [];
  let raw = '';
  for (const [index, unit] of units.entries()) {
    const start = raw.length;
    raw += unit;
    sections.push({ path: 'section/' + (index + 1), start, end: raw.length });
    raw += '\f';
  }
  if (raw.length > 8_000_000) throw new Error('Text exceeds source limit');
  const schema = 'sectioned-text-extraction/v1' as const;
  return {
    schema,
    sourceDigest,
    mediaType,
    units,
    raw,
    sections,
    digest: semanticDigest(schema, [sourceDigest], { mediaType, units }),
  };
}

/** Page counts come from the PDF parser, not an enrichment response. */
export function reconcilePdfPages(
  expectedPages: number,
  pages: readonly PdfPage[],
) {
  if (
    !Number.isSafeInteger(expectedPages) ||
    expectedPages < 1 ||
    expectedPages > 500
  ) {
    throw new Error('Unsupported PDF page count');
  }
  const inventory = new Map<number, PdfPage>();
  for (const page of pages) {
    if (
      !Number.isSafeInteger(page.page) ||
      page.page < 1 ||
      page.page > expectedPages ||
      inventory.has(page.page) ||
      !Number.isSafeInteger(page.rasterImages) ||
      page.rasterImages < 0 ||
      page.text.includes('\u0000') ||
      page.text.includes('\f')
    ) {
      throw new Error('Invalid PDF page inventory');
    }
    inventory.set(page.page, page);
  }
  const units = Array.from({ length: expectedPages }, (_, index) => {
    const page = inventory.get(index + 1);
    return {
      page: index + 1,
      status: !page
        ? 'missing'
        : page.text.trim()
          ? 'text_extracted'
          : 'blank_or_unreadable',
      rasterImages: page?.rasterImages ?? null,
    };
  });
  const missingRanges: { first: number; last: number }[] = [];
  for (const unit of units) {
    if (unit.status !== 'missing') continue;
    const prior = missingRanges.at(-1);
    if (prior && prior.last + 1 === unit.page) prior.last = unit.page;
    else missingRanges.push({ first: unit.page, last: unit.page });
  }
  return {
    units,
    missingRanges,
    inventoryComplete: missingRanges.length === 0,
    textCoverageComplete: units.every(
      (unit) => unit.status === 'text_extracted',
    ),
    // Raster inventory is not visual, table, OCR or semantic verification.
    visualReviewRequired: true as const,
  };
}

export function buildPdfExtraction(
  sourceDigest: string,
  expectedPages: number,
  input: readonly PdfPage[],
): PdfExtraction {
  const coverage = reconcilePdfPages(expectedPages, input);
  if (!/^[a-f0-9]{64}$/.test(sourceDigest) || !coverage.inventoryComplete) {
    throw new Error('Incomplete PDF extraction inventory');
  }
  const pages = input
    .map(({ page, text, rasterImages }) => ({ page, text, rasterImages }))
    .sort((a, b) => a.page - b.page);
  const sections: Section[] = [];
  let raw = '';
  for (const page of pages) {
    const start = raw.length;
    raw += page.text;
    if (page.text.trim()) {
      sections.push({ path: 'page/' + page.page, start, end: raw.length });
    }
    raw += '\f';
  }
  if (raw.length > 8_000_000) throw new Error('PDF text exceeds source limit');
  const schema = 'pdf-text-extraction/v1' as const;
  return {
    schema,
    sourceDigest,
    expectedPages,
    pages,
    raw,
    sections,
    digest: semanticDigest(schema, [sourceDigest], {
      expectedPages,
      pages,
    }),
  };
}

/** PDF source bytes must be verified at the trusted parser boundary.
 * This verifies the exact extracted derivative, never rehashes text as PDF.
 */
export function assertExtractionIdentity(extraction: Extraction): Extraction {
  const rebuilt =
    extraction.schema === 'plain-text-extraction/v1'
      ? extractPlainText(new TextEncoder().encode(extraction.raw))
      : extraction.schema === 'sectioned-text-extraction/v1'
        ? buildSectionedExtraction(
            extraction.sourceDigest,
            extraction.mediaType,
            extraction.units,
          )
        : buildPdfExtraction(
            extraction.sourceDigest,
            extraction.expectedPages,
            extraction.pages,
          );
  if (
    rebuilt.sourceDigest !== extraction.sourceDigest ||
    rebuilt.digest !== extraction.digest ||
    rebuilt.raw !== extraction.raw ||
    JSON.stringify(rebuilt.sections) !== JSON.stringify(extraction.sections)
  ) {
    throw new Error('Extraction identity mismatch');
  }
  return rebuilt;
}

export interface Locator {
  sourceDigest: string;
  extractionDigest: string;
  path: string;
  start: number;
  end: number;
}

export function resolveLocator(
  extraction: Extraction,
  locator: Locator,
): string {
  if (
    locator.sourceDigest !== extraction.sourceDigest ||
    locator.extractionDigest !== extraction.digest ||
    !Number.isSafeInteger(locator.start) ||
    !Number.isSafeInteger(locator.end) ||
    locator.start < 0 ||
    locator.start >= locator.end ||
    !extraction.sections.some(
      (section) =>
        section.path === locator.path &&
        section.start <= locator.start &&
        section.end >= locator.end,
    )
  ) {
    throw new Error('Invalid source locator');
  }
  return extraction.raw.slice(locator.start, locator.end);
}
