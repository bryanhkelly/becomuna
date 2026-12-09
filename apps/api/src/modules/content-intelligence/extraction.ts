import { createHash } from 'node:crypto';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export function canonicalJson(value: Json): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Nonfinite semantic number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error('Invalid semantic JSON');
  }
  return (
    '{' +
    Object.keys(value)
      .sort()
      .map((key) => JSON.stringify(key) + ':' + canonicalJson(value[key]!))
      .join(',') +
    '}'
  );
}

export function sha256(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function semanticDigest(schema: string, parents: readonly string[], content: Json): string {
  return sha256(canonicalJson({ schema, parents: [...parents], content }));
}

export interface Section {
  path: string;
  start: number;
  end: number;
}

export interface Extraction {
  schema: 'plain-text-extraction/v1';
  sourceDigest: string;
  digest: string;
  raw: string;
  sections: Section[];
}

/** Local UTF-8 fixture parser; offsets are UTF-16 code units in immutable raw text. */
export function extractPlainText(bytes: Uint8Array): Extraction {
  if (bytes.length === 0 || bytes.length > 1_000_000) throw new Error('Source size');
  const raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  if (!raw.trim() || raw.includes('\u0000')) throw new Error('Malformed source');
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

export interface Locator {
  sourceDigest: string;
  extractionDigest: string;
  path: string;
  start: number;
  end: number;
}

export function resolveLocator(extraction: Extraction, locator: Locator): string {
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
